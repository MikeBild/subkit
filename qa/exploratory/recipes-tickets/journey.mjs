import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');

const base = process.env.QA_BASE;
const receiver = process.env.QA_FIXTURE_BASE;
const key = process.env.SUBKIT_API_KEY;
const evidence = process.env.QA_RUNTIME + '/evidence';
const report = { schema_version: 1, release: process.env.QA_RELEASE_TAG, family: 'source-control and ticketing', cases: [] };
const connectors = new Map();
let current;
let stage;

async function http(path, { method = 'GET', body, status = 200, page, csrf } = {}) {
  const options = { method, headers: {
    ...(page ? (csrf ? { 'x-subkit-csrf': csrf } : {}) : { authorization: 'Bearer ' + key }),
    ...(body === undefined ? {} : { 'content-type': 'application/json' }),
  }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  const result = page ? await page.evaluate(async ({ path, options }) => {
    const response = await fetch(path, { ...options, signal: AbortSignal.timeout(25000) });
    return { status: response.status, data: await response.json().catch(() => null) };
  }, { path, options }) : await fetch(base + path, { ...options, signal: AbortSignal.timeout(25000) })
    .then(async response => ({ status: response.status, data: await response.json().catch(() => null) }));
  if (result.status !== status) {
    const error = new Error('Unexpected HTTP response');
    const code = result.data?.code;
    error.proof = { path, expected_status: status, actual_status: result.status,
      ...(/^[a-z_]{1,64}$/.test(code ?? '') ? { code } : {}) };
    if (status === 201 && path === '/v1/workflows/drafts' && result.status === 400) {
      const serialized = JSON.stringify(result.data);
      const message = String(result.data?.message ?? result.data?.error ?? '');
      error.proof.validation = {
        ...(message.length < 400 && !/wf_live_|token|credential|authorization/i.test(message) ? { message } : {}),
        transform_mentioned: /transform|expression/i.test(serialized),
        syntax_mentioned: /syntax|javascript|return/i.test(serialized),
        issue_codes: [...new Set((serialized.match(/"[a-z]+_[a-z_]+"/g) ?? [])
          .filter(value => /invalid|syntax|expression|language|transform/.test(value)))].slice(0, 12),
      };
    }
    throw error;
  }
  return result.data;
}

async function fixture(path, method = 'GET') {
  const response = await fetch(receiver + path, { method, signal: AbortSignal.timeout(5000) });
  assert.equal(response.status, 200);
  return response.json();
}

async function signIn(browser) {
  const page = await browser.newPage();
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name="api_key"]');
  await field.fill(key);
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === '/v1/identity/login/start'),
    field.locator('xpath=ancestor::form').locator('button[type="submit"]').click(),
  ]);
  assert.equal(response.status(), 302);
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const { csrf_token: csrf } = await http('/v1/cockpit/bootstrap', { page });
  assert.ok(csrf);
  return { page, csrf };
}

const cases = [
  {
    template: 'github', slug: 'list-issues', input: { owner: 'acme', repo: 'widget' },
    goal: 'Fetch the repository open issue queue, excluding closed issue 12, with no mutation.',
    expected: { calls: 1, ids: [11] },
    check(state, output) {
      assert.equal(state.calls[0].path, '/repos/acme/widget/issues');
      assert.equal(state.calls[0].method, 'GET');
      assert.equal(state.calls[0].query.state, 'open');
      assert.equal(state.issues.length, 2);
      assert.deepEqual(outputIds(output, 'number'), [11]);
    },
  },
  {
    template: 'github', slug: 'create-issue', writes: true,
    input: { owner: 'acme', repo: 'widget', title: 'Synthetic escalation', body: 'Route test only' },
    goal: 'Create exactly one issue in the chosen repository with the authored title and body.',
    expected: { calls: 1, ids: [75] },
    check(state, output, input) {
      assert.equal(state.calls[0].path, '/repos/acme/widget/issues');
      assert.equal(state.calls[0].method, 'POST');
      assert.deepEqual(state.calls[0].body, { title: input.title, body: input.body });
      assert.deepEqual(state.issues.at(-1), { number: 75, state: 'open', title: input.title, body: input.body });
      assert.equal(state.issues.length, 3);
      assert.deepEqual(outputIds(output, 'number'), [75]);
    },
  },
  {
    template: 'jira', slug: 'list-open-issues', input: {},
    goal: 'Fetch the signed-in Jira assignee’s open issues across two cursor pages, preserving localized status.',
    expected: { calls: 2, ids: ['OPS-1', 'OPS-2'] },
    check(state, output) {
      assert.deepEqual(state.calls.map(row => row.path), ['/jira/search/jql', '/jira/search/jql']);
      assert.deepEqual(state.calls.map(row => row.query.nextPageToken ?? null), [null, 'page-two']);
      assert.ok(state.calls.every(row => row.method === 'GET'
        && row.query.jql === 'assignee = currentUser() AND statusCategory != "Done" ORDER BY updated DESC'));
      assert.deepEqual(outputIds(output, 'key'), ['OPS-1', 'OPS-2']);
      assert.match(JSON.stringify(output), /Offen/);
    },
  },
  {
    template: 'github', slug: 'fan-out-issues-prs-releases', input: { owner: 'acme', repo: 'widget' },
    goal: 'Build one triage digest that combines open issues, pull requests and recent releases.',
    expected: { calls: 3, issues: [11], pulls: [81], releases: [91] },
    check(state, output) {
      assert.deepEqual(state.calls.map(row => row.path.split('/').at(-1)).sort(), ['issues', 'pulls', 'releases']);
      assert.ok(state.calls.every(row => row.method === 'GET'));
      assert.deepEqual(outputIds(output?.issues, 'number'), [11]);
      assert.deepEqual(outputIds(output?.pulls, 'number'), [81]);
      assert.deepEqual(outputIds(output?.releases, 'id'), [91]);
    },
  },
];

function outputIds(node, field) {
  const values = [];
  function visit(value) {
    if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') {
      if (Object.hasOwn(value, field)) values.push(value[field]);
      Object.values(value).forEach(visit);
    }
  }
  visit(node);
  return [...new Set(values)];
}

async function configure() {
  const catalog = await http('/v1/connector-templates');
  const templates = Array.isArray(catalog) ? catalog : catalog.items ?? catalog.templates;
  assert.ok(Array.isArray(templates));
  const lists = await Promise.all(templates.map(({ slug }) => http('/v1/connector-templates/' + slug + '/recipes')));
  report.catalog = { connectors: templates.length, recipes: lists.reduce((n, row) => n + row.recipes.length, 0) };
  assert.equal(report.catalog.recipes, 248);
  for (const family of ['github', 'jira']) {
    const saved = await http('/v1/connectors', { method: 'POST', status: 201, body: {
      name: 'Synthetic ' + family, slug: family, driver: 'http', auth_type: 'none',
      environment: 'dev', base_url: 'http://fixture:8081' + (family === 'jira' ? '/jira' : ''),
      template_slug: family,
    } });
    connectors.set(family, saved.id);
  }
}

async function exercise(spec, session, variant = 'released-dag') {
  current = { recipe: spec.template + '/' + spec.slug, goal: spec.goal, expected: spec.expected, input: spec.input };
  current.variant = variant;
  report.cases.push(current);
  await fixture('/_reset', 'POST');
  const before = await fixture('/_state');
  assert.deepEqual(before.calls, []);
  current.fixture_before = before;
  stage = 'read-released-recipe';
  const recipe = await http('/v1/connector-templates/' + spec.template + '/recipes/' + spec.slug);
  assert.equal(recipe.slug, spec.slug);
  assert.ok(recipe.workflow.steps.length > 0);
  current.catalog = { title: recipe.title, version: recipe.version, steps: recipe.workflow.steps.length,
    workflow_sha256: createHash('sha256').update(JSON.stringify(recipe.workflow)).digest('hex') };
  // Accept only known local connector references from these specific released recipes.
  for (const step of recipe.workflow.steps) {
    if (step.kind === 'request') {
      assert.ok(step.url.startsWith('${connector.' + spec.template + '.base_url}/'));
    }
  }
  const definition = { ...recipe.workflow, slug: 'qa-' + spec.template + '-' + spec.slug };
  if (variant === 'configured-recipient') {
    definition.slug += '-configured';
    definition.steps = definition.steps.map(({ url, ...step }) => ({
      ...step, connector_id: connectors.get(spec.template), path: '/repos/acme/widget/issues',
      body: { title: spec.input.title, body: spec.input.body },
    }));
    current.configuration = { recipient: 'acme/widget', added_connector_binding: true,
      replaced_dynamic_destination_with_selected_repository: true, reviewed_payload: definition.steps[0].body };
  }
  if (variant === 'edited-transform') {
    const original = definition.steps.at(-1);
    assert.equal(original.id, 'merge');
    definition.slug += '-configured';
    const expression = 'const [issues, pulls, releases] = input.scope.fan.data; return { issues: issues.fetch_issues.data, pulls: pulls.fetch_pulls.data, releases: releases.fetch_releases.data };';
    definition.steps = [...definition.steps.slice(0, -1), { ...original, language: 'javascript', expression }];
    current.configuration = { step: 'merge', original_expression: original.expression, expression };
  }
  stage = 'save-released-dag';
  const draft = await http('/v1/workflows/drafts', { method: 'POST', status: 201,
    body: { definition },
  });
  assert.equal(draft.current_version_id, null);
  const path = '/v1/workflows/' + draft.workflow_id;
  current.workflow_id = draft.workflow_id;
  current.version_id = draft.version_id;
  stage = 'preview-and-approve';
  const preview = await http(path + '/versions/' + draft.version_id + '/authority-preview?environment=dev');
  const body = { workflow_version_id: draft.version_id, expected_manifest_digest: preview.digest,
    execution_environment: 'dev' };
  current.review = { eligible_for_repeated_runs: preview.eligible_for_repeated_runs, digest: preview.digest,
    issues: preview.manifest?.issues };
  let authority;
  if (spec.writes) {
    authority = await http(path + '/execution-authorities', { ...session, method: 'POST', status: 201, body: {
      ...body, valid_from: preview.suggested_bounds.valid_from, valid_until: preview.suggested_bounds.valid_until,
      max_runs: 1, activation: { expected_current_version_id: null },
    } });
    current.authority_id = authority.id;
  } else {
    await http(path + '/activate-draft', { ...session, method: 'POST', body: {
      ...body, expected_current_version_id: null,
    } });
  }
  assert.equal((await fixture('/_state')).calls.length, 0);
  stage = 'run-and-read';
  const run = await http('/v1/executions', { method: 'POST', body: {
    source: 'saved', workflow_id: draft.workflow_id, input: spec.input, idempotency_key: definition.slug,
    ...(authority ? { execution_authority_id: authority.id } : {}),
  } });
  current.execution = { id: run.execution_id, status: run.status, output: run.output };
  const steps = await http('/v1/executions/' + run.execution_id + '/steps');
  const records = Array.isArray(steps) ? steps : steps.items ?? [];
  current.execution.steps = records.map(row => ({ id: row.step_key, status: row.status, error_code: row.error?.code }));
  current.fixture_after = await fixture('/_state');
  for (const table of ['jira', 'pulls', 'releases']) assert.deepEqual(current.fixture_after[table], before[table]);
  if (!spec.writes) assert.deepEqual(current.fixture_after.issues, before.issues);
  assert.ok(current.fixture_after.calls.every(call => call.response_status === (spec.writes ? 201 : 200)));
  assert.equal(run.status, 'succeeded');
  stage = 'verify-business-outcome';
  assert.equal(current.fixture_after.calls.length, spec.expected.calls);
  spec.check(current.fixture_after, run.output, spec.input);
  if (authority) {
    const refused = await http('/v1/executions', { method: 'POST', status: 409, body: {
      source: 'saved', workflow_id: draft.workflow_id, input: spec.input,
      execution_authority_id: authority.id, idempotency_key: definition.slug + '-second',
    } });
    assert.equal(refused.code, 'execution_authority_unavailable');
    assert.deepEqual(await fixture('/_state'), current.fixture_after);
    current.repeated_start = { code: refused.code, receiver_calls: current.fixture_after.calls.length };
  }
  current.status = 'passed';
}

try {
  stage = 'launch-browser';
  const instance = await chromium.launch({executablePath:process.env.QA_CHROMIUM_EXECUTABLE ?? '/usr/bin/chromium'});
  try {
    stage = 'configure';
    for (let attempt = 0; attempt < 15; attempt++) {
      const egress = await http('/v1/settings/egress.mode');
      if (egress.value === 'permissive') break;
      if (attempt === 14) throw new Error('Fixture egress setting not applied');
      await delay(1000);
    }
    await configure();
    const session = await signIn(instance);
    const selected = process.env.QA_RECURRING_TICKET_CASES
      ? cases.filter(item=>['list-issues','list-open-issues','fan-out-issues-prs-releases'].includes(item.slug))
      : process.env.QA_CASE ? cases.filter(item => item.slug === process.env.QA_CASE) : cases;
    assert.ok(selected.length);
    async function check(spec, variant) {
      try {
        await exercise(spec, session, variant);
      } catch (error) {
        current.status = variant === undefined && error.proof?.code === 'authority_effect_unbound' ? 'requires-configuration' : 'failed';
        const source = error.stack?.match(/journey\.mjs:\d+:\d+/)?.[0];
        current.diagnostic = { stage, kind: error.name, source, ...error.proof };
        current.fixture_after ??= await fixture('/_state').catch(() => null);
        console.log(current.recipe, current.diagnostic);
      }
    }
    for (const spec of selected) {
      await check(spec);
      if (spec.writes && current.status === 'requires-configuration') await check(spec, 'configured-recipient');
      if (spec.slug === 'fan-out-issues-prs-releases' && current.diagnostic?.validation?.transform_mentioned)
        await check(spec, 'edited-transform');
    }
  } finally {
    await instance.close();
  }
} catch (error) {
  report.diagnostic = { stage, kind: error.name, ...error.proof,
    message: String(error.message).split('\n')[0].replace(/wf_live_[\w-]+/g,'[redacted]').slice(0,240) };
} finally {
  report.status = !report.diagnostic && report.cases.every(item => item.status !== 'failed') ? 'passed' : 'failed';
  writeFileSync(evidence + '/result.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ status: report.status, diagnostic: report.diagnostic,
    cases: report.cases.map(({ recipe, status }) => ({ recipe, status })) }));
}
process.exitCode = report.status === 'passed' ? 0 : 1;
