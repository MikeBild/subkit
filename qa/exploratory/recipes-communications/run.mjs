import assert from 'node:assert/strict';
import { appendFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';

const base = new URL(process.env.QA_BASE);
const fixture = new URL(process.env.QA_FIXTURE_BASE);
for (const url of [base, fixture]) assert.equal(url.hostname, '127.0.0.1');
const fixtureOrigin = 'http://fixture:8081';
assert.ok(process.env.SUBKIT_API_KEY && process.env.QA_EVIDENCE);
const authorization = 'Bearer ' + process.env.SUBKIT_API_KEY;
const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
const record = (step, attributes) => appendFileSync(process.env.QA_EVIDENCE,
  JSON.stringify({ time: new Date().toISOString(), step, ...attributes }) + '\n');

async function api(path, expected, method = 'GET', body, browserSession) {
  const headers = {
    'content-type': 'application/json',
    ...(browserSession ? { 'x-subkit-csrf': browserSession.csrf } : { authorization }),
  };
  const options = { method, headers, ...(body !== undefined && { body: JSON.stringify(body) }) };
  const url = new URL(path, base).href;
  let status;
  let payload;
  if (browserSession) {
    ({ status, payload } = await browserSession.page.evaluate(async ({ path, options }) => {
      const response = await fetch(path, options);
      return { status: response.status, payload: await response.json().catch(() => ({})) };
    }, { path, options }));
  } else {
    const response = await fetch(url, { ...options, signal: AbortSignal.timeout(30000) });
    status = response.status;
    payload = await response.json().catch(() => ({}));
  }
  record('product-http', { path: new URL(url).pathname, status,
    ...(status >= 400 && { error: payload.code ?? payload.error, message: payload.message }) });
  if (expected !== null) assert.equal(status, expected, method + ' ' + path);
  return { status, payload };
}

async function receiver() {
  const response = await fetch(new URL('/state', fixture), { signal: AbortSignal.timeout(5000) });
  assert.equal(response.status, 200);
  return response.json();
}

async function signIn(browser) {
  const page = await browser.newPage();
  await page.goto(base.href, { waitUntil: 'domcontentloaded' });
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name="api_key"]');
  await field.fill(process.env.SUBKIT_API_KEY);
  const [login] = await Promise.all([
    page.waitForResponse(response => response.request().method() === 'POST'
      && new URL(response.url()).pathname === '/v1/identity/login/start'),
    field.locator('xpath=ancestor::form').locator('button[type="submit"]').click(),
  ]);
  assert.equal(login.status(), 302, 'Cockpit login submission');
  await field.waitFor({ state: 'hidden' });
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const { status, payload } = await page.evaluate(async () => {
    const response = await fetch('/v1/cockpit/bootstrap');
    return { status: response.status, payload: await response.json() };
  });
  record('cockpit-signed-in', { status });
  assert.equal(status, 200);
  assert.ok(payload.csrf_token);
  return { page, csrf: payload.csrf_token };
}

const cases = {
  room: {
    template: 'slack', recipe: 'post-message', basePath: '/api',
    goal: 'Send a supplied digest exactly once to the explicitly selected Slack room.',
    input: { channel: 'C-QA-DIGEST', text: 'Daily digest\nBuilds: 3 passed\nIncidents: 0' },
    verify(before, after, input) {
      assert.deepEqual(after.requests.slice(before.requests.length).map(({ route, body }) => ({ route, body })),
        [{ route: '/api/chat.postMessage', body: input }]);
      assert.equal(after.messages.length, before.messages.length + 1);
      const row = after.messages.at(-1);
      assert.equal(row.channel, input.channel);
      assert.equal(row.text, input.text);
    },
  },
  revise: {
    template: 'slack', recipe: 'post-then-pause-then-edit', basePath: '/api',
    goal: 'Publish an initial Slack status, then replace it on the same message after the advertised pause.',
    input: { channel: 'C-QA-STAGED', initial_text: 'Processing', final_text: 'Resolved' },
    verify(before, after, input) {
      const calls = after.requests.slice(before.requests.length);
      assert.deepEqual(calls.map(row => row.route), ['/api/chat.postMessage', '/api/chat.update']);
      assert.deepEqual(calls[0].body, { channel: input.channel, text: input.initial_text });
      assert.deepEqual(calls[1].body, { channel: input.channel, text: input.final_text, ts: calls[0].response.ts });
      assert.ok(calls[1].at_ms - calls[0].at_ms >= 2900);
      assert.equal(after.messages.length, before.messages.length + 1);
      assert.deepEqual(after.messages.at(-1), { ...calls[1].body });
    },
  },
  react: {
    template: 'slack', recipe: 'add-reaction', basePath: '/api',
    goal: 'Acknowledge an existing Slack message without adding a new message or changing its text.',
    input: { channel: 'C-QA-SOURCE', timestamp: '1700000000.000001', name: 'white_check_mark' },
    verify(before, after, input) {
      const calls = after.requests.slice(before.requests.length);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].route, '/api/reactions.add');
      assert.deepEqual(calls[0].body, input);
      assert.deepEqual(after.reactions.slice(before.reactions.length), [input]);
      assert.deepEqual(after.seeded, before.seeded);
      assert.deepEqual(after.messages, before.messages);
    },
  },
  email: {
    template: 'sendgrid', recipe: 'send-mail', basePath: '/v3',
    goal: 'Deliver a transactional email to exactly one selected recipient via the published SendGrid route.',
    input: { to: 'recipient@example.invalid', from: 'sender@example.invalid', subject: 'QA notification', text: 'A synthetic update.' },
    verify(before, after, input) {
      const calls = after.requests.slice(before.requests.length);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].route, '/v3/mail/send');
      const expected = {
        personalizations: [{ to: [{ email: input.to }] }],
        from: { email: input.from }, subject: input.subject,
        content: [{ type: 'text/plain', value: input.text }],
      };
      assert.deepEqual(calls[0].body, expected);
      assert.deepEqual(after.mail.slice(before.mail.length), [expected]);
    },
  },
  'email-templates': {
    template: 'sendgrid', recipe: 'list-templates', basePath: '/v3', input: {},
    goal: 'Discover the registration confirmation and distinguish it from the waitlist template.',
    verify(before, after) {
      const calls = after.requests.slice(before.requests.length);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].route, '/v3/templates');
      assert.deepEqual(calls[0].query, { generations: 'dynamic', page_size: '50' });
      assert.deepEqual(calls[0].response.result.map(template => [template.id, template.name]),
        [['d-qa-confirmation', 'Registration confirmation'], ['d-qa-waitlist', 'Waitlist notice']]);
      assert.deepEqual(after.mail, before.mail);
    },
  },
  'email-template-send': {
    template: 'sendgrid', recipe: 'send-from-template', basePath: '/v3',
    input: { to: 'registrant@example.invalid', from: 'registrations@example.invalid',
      template_id: 'd-qa-confirmation', data: { first_name: 'Mira', reference: 'QA-204' } },
    goal: 'Send a personalized confirmation using the selected dynamic template to one controlled mailbox.',
    verify(before, after, input) {
      const calls = after.requests.slice(before.requests.length);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].route, '/v3/mail/send');
      assert.equal(calls[0].status, 202);
      assert.deepEqual(calls[0].body, { personalizations: [{ to: [{ email: input.to }],
        dynamic_template_data: input.data }], from: { email: input.from }, template_id: input.template_id });
      assert.equal(after.mail.length, before.mail.length + 1);
      assert.deepEqual(after.rendered.slice(before.rendered.length), [{ template: input.template_id,
        to: [{ email: input.to }], from: { email: input.from }, subject: 'Registration confirmation',
        text: 'Hello Mira, your reference is QA-204.' }]);
    },
  },
  analytics: {
    template: 'google-gmail', solution: 'daily-analytics-report',
    goal: 'Deliver one daily analytics digest with independently verified yesterday metrics and ranked pages.',
    input: { property_id: '123456789', recipient: 'analytics-recipient@example.invalid', sender: 'analytics-sender@example.invalid' },
    verify(before, after, input, output) {
      const calls = after.requests.slice(before.requests.length);
      assert.deepEqual(calls.map(row => row.route), [
        '/v1beta/properties/123456789:runReport',
        '/v1beta/properties/123456789:runReport',
        '/gmail/v1/users/me/messages/send',
      ]);
      for (const call of calls.slice(0, 2)) {
        assert.deepEqual(call.body.dateRanges, [{ startDate: 'yesterday', endDate: 'yesterday' }]);
      }
      assert.equal(calls[1].body.limit, 5);
      assert.equal(after.reports.length, before.reports.length + 1);
      const report = after.reports.at(-1);
      assert.ok(report.mime.includes('From: ' + input.sender));
      assert.ok(report.mime.includes('To: ' + input.recipient));
      assert.ok(report.mime.includes('Subject: Daily analytics report'));
      const html = Buffer.from(report.mime.split('\r\n\r\n')[1], 'base64').toString('utf8');
      assert.ok(html.includes('12 active users, 21 sessions, 42 page views.'));
      assert.ok(html.includes('<td>/home</td><td>31</td>'));
      assert.ok(html.includes('<td>/pricing</td><td>11</td>'));
      record('decoded-mime-html', { id: 'analytics', recipient: input.recipient, html });
      assert.deepEqual(output, { active_users: 12, sessions: 21, page_views: 42, top_page: '/home', message_id: report.id });
    },
  },
  chat: {
    template: 'google-chat', guide: true, basePath: '/v1',
    goal: 'Verify the configured Google Chat API route can keep a reply on an explicitly selected fixture thread.',
    input: {},
    verify(before, after) {
      const calls = after.requests.slice(before.requests.length);
      assert.deepEqual(calls.map(row => row.route), ['/v1/spaces', '/v1/spaces/QA-SELECTED/messages']);
      assert.equal(after.chat.length, before.chat.length + 1);
      assert.deepEqual(after.chat.at(-1), {
        name: 'spaces/QA-SELECTED/messages/QA-REPLY',
        thread: { name: 'spaces/QA-SELECTED/threads/QA-EXISTING' },
        text: 'Synthetic thread reply',
      });
    },
  },
};

async function connectorFor(template, basePath) {
  const { payload: existing } = await api('/v1/connectors', 200);
  const rows = existing.items ?? existing.connectors ?? existing;
  let connector = rows.find(row => row.slug === template);
  if (!connector) {
    ({ payload: connector } = await api('/v1/connectors', 201, 'POST', {
      name: 'Synthetic ' + template, slug: template, environment: 'dev', driver: 'http',
      auth_type: 'none', base_url: fixtureOrigin + basePath, template_slug: template, template_source: 'builtin',
    }));
  }
  assert.equal(connector.base_url, fixtureOrigin + basePath);
  return connector;
}

const boundary = (variables = {}) => ({ variables, max_body_bytes: 4096, max_calls: 1 });

async function runCase(id, test, session) {
  record('case-expected', { id, goal: test.goal, template: test.template, recipe: test.recipe,
    solution: test.solution, guide: test.guide });
  const catalog = '/v1/connector-templates/' + test.template;
  const { payload: templates } = await api('/v1/connector-templates', 200);
  const template = templates.items.find(row => row.slug === test.template);
  const publishedBase = template.base_url;
  let publishedWorkflow;
  let steps;
  if (test.solution) {
    const { payload: pack } = await api('/v1/recipe-packs/solutions', 200);
    const entry = pack.recipes.find(row => row.recipe_slug === test.solution);
    assert.ok(entry?.workflow.steps.length);
    publishedWorkflow = entry.workflow;
    const bindings = new Map();
    for (const binding of entry.connectors) {
      const source = templates.items.find(row => row.slug === binding.template);
      const connector = await connectorFor(binding.template, new URL(source.base_url).pathname.replace(/\/$/, ''));
      bindings.set(binding.placeholder, connector.id);
      if (binding.connector_id) bindings.set(binding.connector_id, connector.id);
    }
    const cli = process.env.QA_RELEASE_CLI;
    assert.ok(cli && process.env.QA_CLI_HOME);
    const { payload: inventory } = await api('/v1/workflows', 200);
    const rows = inventory.items ?? inventory;
    const existing = rows.find(row => row.slug === test.solution);
    const command = existing ? { status: 0, stdout: JSON.stringify(existing) } : spawnSync(cli, ['workflows', 'create', '--from-recipe', test.solution,
      '--bind', 'google-analytics=google-analytics,google-gmail=google-gmail',
      '--input', JSON.stringify(test.input), '--json'], {
      encoding: 'utf8', timeout: 60000, env: { ...process.env, HOME: process.env.QA_CLI_HOME,
        SUBKIT_ENGINE_URL: base.origin, NO_UPDATE_CHECK: '1' },
    });
    assert.equal(command.status, 0, 'released CLI recipe installation');
    const installed = JSON.parse(command.stdout);
    assert.equal(installed.slug, test.solution);
    const installedPath = '/v1/workflows/' + installed.id;
    const original = await api(installedPath + '/versions/' + installed.current_version_id + '/authority-preview?environment=dev', 200);
    const beforeGrant = await receiver();
    const refusal = await api(installedPath + '/execution-authorities', 409, 'POST', {
      workflow_version_id: installed.current_version_id, expected_manifest_digest: original.payload.digest,
      execution_environment: 'dev', valid_from: original.payload.suggested_bounds.valid_from,
      valid_until: original.payload.suggested_bounds.valid_until, max_runs: 1,
    }, session);
    assert.equal(refusal.payload.code, 'authority_effect_unbound');
    assert.equal((await receiver()).requests.length, beforeGrant.requests.length);
    record('published-install-refusal', { id, workflowId: installed.id, versionId: installed.current_version_id,
      trigger: installed.trigger, preview: original.payload.request_refusals,
      code: refusal.payload.code, receiverDelta: 0,
      workaround: 'Pin the analytics property in both paths and explicitly bound each fixture request.' });
    steps = publishedWorkflow.steps.map(step => {
      if (step.kind !== 'request') return step;
      assert.ok(bindings.has(step.connector_id));
      const path = step.path.replace('${input.property_id}', test.input.property_id);
      return { ...step, connector_id: bindings.get(step.connector_id), path, boundary: boundary() };
    });
  } else {
    assert.ok(publishedBase.endsWith(test.basePath));
    const connector = await connectorFor(test.template, test.basePath);
    if (test.guide) {
      const { payload: list } = await api(catalog + '/recipes', 200);
      assert.deepEqual(list.recipes, []);
      record('guide-scope', { id, catalogRecipes: 0, publishedBase, publishedSetup: template.setup_instructions,
        exercised: 'Built-in template binding and documented Chat REST list and reply operations; synthetic pre-existing space and thread.',
        omitted: 'Google Cloud provisioning, OAuth consent, real credentials, domain publishing and real delivery.' });
      steps = [
        { id: 'spaces', kind: 'request', method: 'GET', connector_id: connector.id, path: '/spaces' },
        { id: 'reply', kind: 'request', method: 'POST', connector_id: connector.id, path: '/spaces/QA-SELECTED/messages',
          query: { messageReplyOption: 'REPLY_MESSAGE_OR_FAIL' }, headers: { 'Content-Type': 'application/json' },
          body: { text: 'Synthetic thread reply', thread: { name: 'spaces/QA-SELECTED/threads/QA-EXISTING' } } },
      ];
    } else {
      const { payload: recipe } = await api(catalog + '/recipes/' + test.recipe, 200);
      assert.equal(recipe.slug, test.recipe);
      assert.ok(recipe.workflow?.steps?.length, 'executable catalog workflow');
      publishedWorkflow = recipe.workflow;
      const prefix = '${connector.' + test.template + '.base_url}';
      steps = publishedWorkflow.steps.map(step => {
        if (step.kind !== 'request') return step;
        const { url, ...request } = step;
        assert.ok(url.startsWith(prefix + '/'));
        return { ...request, connector_id: connector.id, path: url.slice(prefix.length), boundary: boundary() };
      });
    }
  }
  const definition = { ...(publishedWorkflow ?? { name: 'Google Chat guide fixture' }), steps,
    slug: 'qa-communications-' + id + '-' + crypto.randomUUID().slice(0, 8) };
  const { payload: draft } = await api('/v1/workflows/drafts', 201, 'POST', { definition });
  const path = '/v1/workflows/' + draft.workflow_id;
  const { payload: reopened } = await api(path + '/draft', 200);
  assert.deepEqual(reopened.definition.steps.map((step, index) =>
    Object.fromEntries(Object.keys(definition.steps[index]).map(key => [key, step[key]]))), definition.steps);
  record('catalog-and-draft', { id, publishedBase, publishedWorkflow, definition, workflowId: draft.workflow_id, versionId: draft.version_id });
  const before = await receiver();
  const { payload: review } = await api(path + '/versions/' + draft.version_id + '/authority-preview?environment=dev', 200);
  const preview = {
    workflow_version_id: draft.version_id, expected_manifest_digest: review.digest, execution_environment: 'dev',
    valid_from: review.suggested_bounds?.valid_from, valid_until: review.suggested_bounds?.valid_until,
    max_runs: 1, activation: { expected_current_version_id: null },
  };
  const { payload: grant } = await api(path + '/execution-authorities', 201, 'POST', preview, session);
  const authorityId = grant.id ?? grant.authority?.id;
  assert.ok(authorityId);
  assert.equal((await receiver()).requests.length, before.requests.length);
  let status;
  let run;
  if (test.solution) {
    const { status: scheduleStatus, payload: schedule } = await api('/v1/schedules', null, 'POST', {
      workflow_id: draft.workflow_id, cron: '* * * * *', timezone: 'Europe/Berlin',
      execution_mode: 'dev', input: test.input,
    });
    assert.ok([200, 201].includes(scheduleStatus) && schedule.id);
    record('accelerated-schedule', { id, scheduleId: schedule.id, cadence: '* * * * *',
      readiness: schedule.automation_readiness, original: definition.trigger });
    try {
      for (let i = 0; i < 45; i++) {
        const { payload } = await api('/v1/executions?workflow_id=' + draft.workflow_id + '&limit=10', 200);
        const rows = payload.items ?? payload;
        run = rows.find(item => ['succeeded', 'failed'].includes(item.status));
        if (run) break;
        await delay(2000);
      }
      assert.ok(run, 'scheduled execution finished');
      assert.equal(run.request_source, 'scheduler');
      ({ status, payload: run } = await api('/v1/executions/' + run.id, 200));
      assert.equal(run.request_source, 'scheduler');
      const { payload: result } = await api('/v1/executions/' + run.id + '/steps', 200);
      const steps = result.items ?? result;
      assert.deepEqual(steps.map(step => step.status), Array(5).fill('succeeded'));
      run.output = steps.find(step => step.step_key === 'result')?.output_preview;
      run.execution_id = run.id;
      const { payload: occurrences } = await api(path + '/schedule-occurrences', 200);
      const occurrence = occurrences.items.find(item => item.execution_id === run.id);
      assert.equal(occurrence?.schedule_id, schedule.id);
      assert.equal(occurrence.state, 'ran');
      record('scheduled-occurrence', { id, occurrence, steps: steps.map(step => ({ key: step.step_key, status: step.status })) });
    } finally {
      await api('/v1/schedules/' + schedule.id, 200, 'DELETE');
    }
  } else {
    ({ status, payload: run } = await api('/v1/executions', null, 'POST', {
      source: 'saved', workflow_id: draft.workflow_id, input: test.input,
      execution_authority_id: authorityId, idempotency_key: definition.slug,
    }));
  }
  const after = await receiver();
  record('independent-receiver', { id, execution: { status, workflowStatus: run.status, id: run.execution_id, code: run.code, output: run.output },
    before, after, delta: after.requests.length - before.requests.length });
  if (id.startsWith('email-template')) {
    assert.ok(run.execution_id, 'template recipe returned an execution ID');
    const { payload: detail } = await api('/v1/executions/' + run.execution_id, 200);
    const { payload: steps } = await api('/v1/executions/' + run.execution_id + '/steps', 200);
    const entries = steps.items ?? steps;
    record('independent-workflow-read', { id, status: detail.status,
      steps: entries.map(step => ({ key: step.step_key, status: step.status, output: step.output_preview })) });
    assert.equal(detail.status, 'succeeded');
    assert.deepEqual(entries.map(step => step.status), ['succeeded']);
    if (id === 'email-templates') {
      assert.match(JSON.stringify(entries[0].output_preview), /d-qa-confirmation/);
      assert.match(JSON.stringify(entries[0].output_preview), /d-qa-waitlist/);
    }
  }
  test.verify(before, after, test.input, run.output);
  assert.equal(status, 200);
  assert.equal(run.status, 'succeeded');
  record('case-result', { id, status: 'passed', qualifies: !test.guide });
}

const browser = await chromium.launch({ ...(process.env.QA_CHROMIUM && { executablePath: process.env.QA_CHROMIUM }) });
try {
  await api('/v1/settings/egress.mode', 200, 'PUT', { value: 'permissive' });
  let mode;
  for (let attempt = 0; attempt < 15; attempt++) {
    const { payload } = await api('/v1/settings/egress.mode', 200);
    mode = payload.value;
    if (mode === 'permissive') break;
    await delay(500);
  }
  assert.equal(mode, 'permissive');
  const session = await signIn(browser);
  for (const id of process.argv.slice(2)) {
    assert.ok(cases[id], 'registered test case');
    try { await runCase(id, cases[id], session); }
    catch (error) {
      record('case-result', { id, status: 'failed', reason: error.message.split('\n')[0] });
      process.exitCode = 1;
    }
  }
} finally {
  await browser.close();
}
