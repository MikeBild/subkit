import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { PIN } from '../../release-pin.mjs';
import { subjectEngineVersion } from '../subject-version.mjs';

const e = process.env;
const started = performance.now();
const source = 'curator-source';
const moved = 'curator-moved';
const target = 'curator-target';
const intakeOnly = 'curator-intake-only';
const observations = {
  release: e.QA_RELEASE_TAG ?? PIN.tag, version: subjectEngineVersion(e, PIN.tag), persona: 'Synthetic catalog curator with workspace administrator permissions',
  machine_sha256: e.QA_MACHINE_SHA, image: e.SUBKIT_IMAGE,
  engine_binary_sha256: e.QA_ENGINE_BINARY_SHA, cli_binary_sha256: e.QA_CLI_SHA,
  image_config: e.QA_ENGINE_ID, cases: {},
};
let key;
async function api(path, method = 'GET', body, expected = 200, credential = key) {
  const response = await fetch(e.QA_BASE + path, {
    method, signal: AbortSignal.timeout(15000),
    headers: { 'Content-Type': 'application/json', ...(credential ? { Authorization: 'Bearer ' + credential } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  assert.equal(response.status, expected, method + ' ' + path);
  return response.json();
}
function cli(args, expected = 0) {
  const result = spawnSync(e.QA_RUNTIME + '/subkit', ['categories', ...args], {
    encoding: 'utf8', timeout: 20000,
    env: { PATH: e.PATH, HOME: e.QA_RUNTIME + '/home', SUBKIT_ENGINE_URL: e.QA_BASE, SUBKIT_API_KEY: key,
      NO_COLOR: '1', NO_UPDATE_CHECK: '1', SUBKIT_DEBUG_FILE: e.QA_RUNTIME + '/cli-debug.raw' },
  });
  if (expected === 0) assert.equal(result.status, 0, args.join(' '));
  else assert.ok(result.status > 0, 'CLI rejected edit');
  return { exit: result.status, text: result.stdout.trim(), ...(result.status ? {
    error: result.stderr.trim().replace(/wf_live_[\w-]+/g, '[redacted]'),
  } : {}) };
}
async function vocab() {
  const { categories } = await api('/v1/categories');
  return Object.fromEntries(categories.map(row => [row.category, row]));
}
async function metadata(name, purpose, aliases) {
  const row = (await vocab())[name];
  return api('/v1/categories/' + name + '/rename', 'POST', {
    to: name, purpose, aliases, expected_source_revision: row.revision, expected_target_revision: row.revision,
  });
}
const objects = [];
async function fixture(path, kind, body) {
  const created = await api(path, 'POST', body, 201);
  assert.ok(created.id);
  objects.push({ path: path + '/' + created.id, kind, id: created.id });
}
async function snapshot() {
  return Promise.all(objects.map(async item => {
    const object = await api(item.path);
    assert.equal(object.id, item.id, 'public object ID is stable');
    return { kind: item.kind, id: object.id, category: object.category,
      category_source: object.category_source, name: object.name ?? object.display_name ?? object.title,
      ...(item.kind === 'intake' ? { state: object.state, admitted_target_id: object.admitted_target_id,
        original_body: object.original_snapshot?.body } : {}),
    };
  }));
}
function verifyObjects(before, after, from, to) {
  assert.deepEqual(after, before.map(row => row.category === from
    ? { ...row, category: to, ...(row.category_source ? { category_source: 'human' } : {}) } : row));
}
async function listing(label, rows) {
  const json = JSON.parse(cli(['list', '--json']).text);
  const text = cli(['list']).text;
  const categoryRows = (await vocab());
  const kinds = ['workflow', 'connector', 'knowledge_source', 'skill', 'file', 'task', 'intake'];
  assert.ok(Array.isArray(json));
  const rendered = text.split('\n').map(line => line.split('\t'));
  const [header] = rendered;
  assert.deepEqual(header.slice(0, 2), ['category', 'total']);
  assert.deepEqual(header.slice(2).filter(kind => kind !== 'intake'), kinds.slice(0, -1));
  for (const category of new Set(rows.map(row => row.category))) {
    const tally = Object.fromEntries(kinds.map(kind => [kind, rows.filter(row => row.category === category && row.kind === kind).length]));
    const total = Object.values(tally).reduce((a, b) => a + b);
    assert.deepEqual(categoryRows[category].counts, tally);
    assert.equal(categoryRows[category].total, total);
    assert.deepEqual(json.find(row => row.category === category), { category, total, ...tally });
    const row = rendered.find(cols => cols[0] === category);
    assert.ok(row, 'category present in CLI text');
    assert.equal(Number(row[1]), total);
    assert.equal(row.length, header.length);
    header.slice(2).forEach((kind, i) => assert.equal(Number(row[i + 2]), tally[kind]));
  }
  const related = line => /curator-|category|knowledge_source/i.test(line);
  observations.cases[label] = { objects: rows,
    cli_text: text.split('\n').filter(related).join('\n'),
    cli_json: json.filter(row => row.category.startsWith('curator-')),
    metadata: Object.fromEntries(Object.entries(categoryRows).filter(([name]) => name.startsWith('curator-'))),
  };
  return categoryRows;
}
try {
  assert.equal((await api('/health')).version, observations.version);
  const boot = await api('/v1/bootstrap/complete', 'POST', { token: e.SUBKIT_BOOTSTRAP_KEY,
    admin_email: 'curator@subkit-qa.example', tenant_name: 'Catalog curator QA',
    llm_provider: 'mock', llm_api_key: 'mock' });
  key = (await api('/v1/identity/api-keys', 'POST', { owner_kind: 'user', owner_id: boot.user_id,
    name: 'Synthetic catalog curator' }, 201, boot.api_key)).plaintext_key;
  const connector = (name, category) => ({ name, slug: name.toLowerCase().replaceAll(' ', '-'),
    driver: 'http', base_url: 'https://curator-fixture.example.test', auth_type: 'none', environment: 'dev', category });
  await fixture('/v1/connectors', 'connector', connector('Curator Source Connector', source));
  await fixture('/v1/connectors', 'connector', connector('Curator Target Connector', target));
  await fixture('/v1/workflows', 'workflow', { name: 'Curator Workflow', slug: 'curator-workflow',
    category: source, input_schema: { type: 'object' },
    steps: [{ id: 'format', kind: 'transform', language: 'javascript', expression: 'return 42;' }] });
  // The Inbox merges a note that closely resembles an open one, so the two notes need different subjects.
  const intake = (category, suffix, title, body) => ({ category, title, body, captured_at: '2026-11-23T12:00:00.000Z', client_request_id: '77000000-0000-4000-8000-00000000000' + suffix });
  await fixture('/v1/intake/items', 'intake', intake(source, '1', 'Harbour crane inspection', 'The harbour crane needs new brake pads before Monday.'));
  await fixture('/v1/intake/items', 'intake', intake(intakeOnly, '2', 'Autumn menu tasting', 'Guests preferred the pumpkin soup with roasted hazelnuts.'));
  await metadata(source, 'Human source purpose', ['Source alias']);
  await metadata(target, 'Human target purpose', ['Target alias']);
  const original = await snapshot();
  const initial = await listing('list_initial', original);
  assert.equal(initial[source].purpose_source, 'human');
  assert.equal(initial[target].purpose_source, 'human');
  const intakeText = observations.cases.list_initial.cli_text.split('\n').find(line => line.includes(intakeOnly));
  const intakeJson = observations.cases.list_initial.cli_json.find(row => row.category === intakeOnly);
  const shown = intakeText.split('\t');
  const renderedKindSum = shown.slice(2).reduce((sum, value) => sum + Number(value), 0);
  assert.equal(intakeJson.intake, 1);
  observations.cases.intake_visibility = { row: intakeText, json: intakeJson, status: renderedKindSum === intakeJson.total ? "passed" : "failed",
    rendered_kind_sum: renderedKindSum,
    user_effect: renderedKindSum < intakeJson.total
      ? 'Default CLI text cannot identify which kind accounts for this category total'
      : 'Default CLI text accounts for every object kind in this category' };
  const rename = cli(['rename', source, moved]);
  assert.ok(rename.text.includes('3 objects moved'));
  const movedObjects = await snapshot();
  verifyObjects(original, movedObjects, source, moved);
  const afterMove = await listing('rename_unused', movedObjects);
  observations.cases.rename_unused.cli_result = rename.text;
  assert.equal(afterMove[source], undefined);
  assert.equal(afterMove[moved].purpose, 'Human source purpose');
  assert.equal(afterMove[moved].purpose_source, 'human');
  assert.ok(afterMove[moved].aliases.includes('Source alias'));
  assert.ok(afterMove[moved].aliases.includes(source));
  observations.cases.rename_unused.status = 'passed';
  const beforeRejected = await snapshot();
  const invalid = cli(['rename', moved, 'Invalid Name!'], 1);
  await api('/v1/categories/' + moved + '/rename', 'POST', { to: target, purpose: 'Must not win',
    aliases: ['Must not persist'], expected_source_revision: null, expected_target_revision: afterMove[target].revision }, 409);
  const afterRejected = await snapshot();
  assert.deepEqual(afterRejected, beforeRejected);
  const rejected = await vocab();
  assert.deepEqual(rejected, afterMove);
  observations.cases.rejection = { status: "passed", cli: invalid, stale_revision_http: 409, before: beforeRejected, after: afterRejected };
  const merge = JSON.parse(cli(['rename', moved, target, '--json']).text);
  assert.equal(merge.total, 3);
  assert.equal(merge.moved.intake, 1);
  assert.equal(merge.purpose_generation, 'not_requested');
  const mergedObjects = await snapshot();
  verifyObjects(movedObjects, mergedObjects, moved, target);
  const afterMerge = await listing('merge_existing', mergedObjects);
  observations.cases.merge_existing.cli_result = merge;
  assert.equal(afterMerge[moved], undefined);
  assert.equal(afterMerge[target].purpose, 'Human target purpose');
  assert.equal(afterMerge[target].purpose_source, 'human');
  for (const alias of ['Target alias', 'Source alias', source, moved]) assert.ok(afterMerge[target].aliases.includes(alias), alias);
  observations.cases.merge_existing.status = 'passed';
} catch (error) {
  observations.failure = { message: String(error.message).replace(/wf_live_[\w-]+/g, '[redacted]'), location: error.stack?.split('\n').find(line => line.includes('cases.mjs'))?.trim() };
  console.error(observations.failure);
  process.exitCode = 1;
} finally {
  const usage = process.resourceUsage();
  observations.resources = { elapsed_seconds: (performance.now() - started) / 1000,
    max_rss_kib: usage.maxRSS, cpu_seconds: (usage.userCPUTime + usage.systemCPUTime) / 1e6 };
  writeFileSync(e.QA_RESULTS + '/observations.json', JSON.stringify(observations, null, 2) + '\n');
}
