import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { writeEngineRequestProof } from '../../exploratory/engine-request-proof.mjs';

const env = process.env;
const base = '/v1/tenant/branding';
const output = env.QA_FIRST_OUTPUT;
const start = Date.now();
const report = { release: JSON.parse(env.QA_RELEASE).tag, cli_sha256: env.QA_FIRST_CLI_SHA,
  engine_sha256: env.QA_FIRST_ENGINE_SHA, cases: [] };
const clean = value => String(value).replaceAll(env.QA_FIRST_BOOTSTRAP, '[fixture-token]')
  .replace(/wf_live_[\w-]+/g, '[fixture-key]').replaceAll(process.cwd(), '[fixture-directory]');
let admin;
let reader;
let row;
async function http(path, { method = 'GET', body, key = admin } = {}) {
  const response = await fetch(env.QA_BASE + path, { method, signal: AbortSignal.timeout(18000), headers: {
    ...(key ? { authorization: 'Bearer ' + key } : {}), 'content-type': 'application/json',
  }, body: body === undefined ? undefined : JSON.stringify(body) });
  const bytes = Buffer.from(await response.arrayBuffer());
  let data;
  try { data = JSON.parse(bytes); } catch {}
  row?.http.push({ method, path, status: response.status, code: data?.code ?? null });
  return { status: response.status, data, bytes };
}
async function fixture(path, body, status) {
  const result = await http(path, { method: 'POST', body });
  assert.equal(result.status, status, path);
  return result.data;
}
function cli(body) {
  const args = ['branding', 'update', '-'];
  const p = spawnSync(env.QA_FIRST_CLI, args, { input: JSON.stringify(body), encoding: 'utf8', timeout: 20000,
    env: { PATH: env.PATH, HOME: env.QA_FIRST_CLI_HOME, SUBKIT_ENGINE_URL: env.QA_BASE,
      SUBKIT_API_KEY: admin, NO_COLOR: '1', NO_UPDATE_CHECK: '1' } });
  assert.ifError(p.error);
  row.cli.push({ args, exit: p.status, stdout: clean(p.stdout), stderr: clean(p.stderr) });
  let value;
  try { value = JSON.parse(p.stdout); } catch {}
  return { exit: p.status, code: value?.code ?? null, revision: value?.revision ?? null };
}
const patch = (revision, subtitle, extra = {}) => ({
  revision, display_name: 'Synthetic branding wire', subtitle, palette: 'teal',
  logos: { light: { operation: 'keep' }, dark: { operation: 'keep' } }, ...extra,
});
async function view() {
  const r = await http(base, { key: reader });
  assert.equal(r.status, 200);
  return r.data;
}
function engineProof(name, cliCount, priorCount) {
  const log = readFileSync('engine.log', 'utf8').split('\n').flatMap(line => {
    try { return [JSON.parse(line)]; } catch { return []; }
  });
  const recorded = log.filter(event => event.module === 'http' && event.action === 'request.completed' &&
    event.method === 'PUT' && event.path === base && event.trace_id?.startsWith('cli-') && Date.parse(event.ts) >= start);
  assert.equal(recorded.length, priorCount + cliCount);
  const entries = recorded.slice(priorCount);
  writeEngineRequestProof(output, start, [
    ...entries.map(event => ({ method: 'PUT', path: base, status: event.status, traceId: event.trace_id, execution: null })),
    ...row.http.filter(event => event.path !== '/openapi.json').map(event => ({ ...event,
      path: event.path.split('?')[0], execution: null })),
  ], 'engine.log');
  writeFileSync(output + '/' + name + '-requests.jsonl', readFileSync(output + '/engine-requests.jsonl'));
  return entries.map(event => event.status);
}
async function test(id, expected, basis, exercise) {
  row = { id, expected, basis, status: 'inconclusive', cli: [], http: [], observed: {} };
  report.cases.push(row);
  try {
    const check = await exercise(row.observed);
    row.status = 'failed';
    check();
    row.status = 'passed';
  } catch (error) {
    row.reason = clean(error.message).slice(0, 900);
    process.exitCode = 1;
  }
}

try {
  const boot = await fixture('/v1/bootstrap/complete', { token: env.QA_FIRST_BOOTSTRAP,
    admin_email: 'branding-wire@example.test', tenant_name: 'Synthetic branding wire',
    llm_provider: 'mock', llm_api_key: 'mock' }, 200);
  admin = boot.api_key;
  const issue = id => fixture('/v1/identity/api-keys', { owner_kind: 'user', owner_id: id, name: 'Synthetic branding reader' }, 201);
  admin = (await issue(boot.user_id)).plaintext_key;
  const person = await fixture('/v1/identity/users', { email: 'branding-reader@example.test',
    display_name: 'Synthetic branding reader', role: 'member', invite: {} }, 201);
  await fixture('/v1/identity/invites/redeem', { token: person.invite.plaintext_token }, 200);
  reader = (await issue(person.id)).plaintext_key;

  await test('branding-subtitle-obeys-unicode-code-point-limit',
    'The published JSON Schema maxLength of 160 accepts a subtitle of exactly 160 Unicode characters, including supplementary-plane characters, and refuses 161 characters.',
    ['apps/engine/src/http/routes/tenant-branding.ts:92-101,132-136',
      'apps/engine/src/identity/tenant-branding-contract.ts:18-29'],
    async o => {
      const api = await http('/openapi.json');
      assert.equal(api.status, 200);
      let schema = api.data.paths[base].put.requestBody.content['application/json'].schema;
      if (schema.$ref) schema = api.data.components.schemas[schema.$ref.split('/').at(-1)];
      o.maxLength = schema.properties.subtitle.maxLength;
      assert.equal(o.maxLength, 160);
      const ascii = 'A'.repeat(160);
      const unicode = '🟦'.repeat(160);
      const now = await view();
      const control = await http(base, { method: 'PUT', body: patch(now.revision, ascii) });
      const before = await view();
      o.control = { status: control.status, exact: before.subtitle === ascii, revision: before.revision };
      assert.equal(control.status, 200);
      assert.ok(o.control.exact);
      const refused = await http(base, { method: 'PUT', body: patch(before.revision, 'A'.repeat(161)) });
      const afterRefusal = await view();
      o.negative = { status: refused.status, code: refused.data?.code, unchanged: JSON.stringify(before) === JSON.stringify(afterRefusal) };
      o.input = { codePoints: [...unicode].length, utf16Units: unicode.length };
      o.cli = cli(patch(before.revision, unicode));
      const afterCli = await view();
      const direct = await http(base, { method: 'PUT', body: patch(afterCli.revision, unicode) });
      const afterDirect = await view();
      o.httpUnicode = { status: direct.status, code: direct.data?.code ?? null };
      o.cliReadback = { revision: afterCli.revision, exact: afterCli.subtitle === unicode, retainedAscii: afterCli.subtitle === ascii };
      o.httpReadback = { revision: afterDirect.revision, exact: afterDirect.subtitle === unicode, retainedAscii: afterDirect.subtitle === ascii };
      o.engine = engineProof('unicode', 1, 0);
      return () => {
        assert.deepEqual(o.negative, { status: 400, code: 'invalid_request', unchanged: true });
        assert.equal(o.cli.exit, 0);
        assert.deepEqual(o.engine, [200]);
        assert.ok(o.cliReadback.exact && o.httpReadback.exact);
        assert.equal(o.httpUnicode.status, 200);
      };
    });

  await test('branding-omitted-app-icon-preserves-asset-during-cli-update',
    'Updating only a subtitle with app_icon omitted preserves both normalized application icon sizes.',
    ['apps/engine/src/http/routes/tenant-branding.ts:50-65,92-101',
      'apps/engine/src/identity/tenant-branding-contract.ts:18-29'],
    async o => {
      const png = spawnSync('convert', ['-size', '512x512', 'xc:#268193', 'png:-'], { timeout: 6000 });
      assert.ifError(png.error);
      assert.equal(png.status, 0);
      const current = await view();
      const seeded = await http(base, { method: 'PUT', body: patch(current.revision, 'Synthetic initial subtitle',
        { app_icon: { operation: 'replace', mime_type: 'image/png', content_base64: png.stdout.toString('base64') } }) });
      assert.equal(seeded.status, 200);
      const icon = async branding => {
        const proofs = [];
        for (const size of [192,512]) {
          const path = branding.app_icon_urls['icon_' + size];
          assert.equal(typeof path, 'string');
          const r = await http(path, { key: reader });
          proofs.push({ size, status: r.status, sha256: createHash('sha256').update(r.bytes).digest('hex') });
        }
        return proofs;
      };
      const before = await view();
      o.before = await icon(before);
      assert.ok(o.before.every(entry => entry.status === 200));
      o.cli = cli(patch(before.revision, 'Synthetic updated subtitle'));
      const after = await view();
      o.after = after.app_icon ? await icon(after) : [];
      o.revisions = [before.revision, after.revision];
      o.subtitleMatches = after.subtitle === 'Synthetic updated subtitle';
      o.engine = engineProof('icon', 1, 1);
      return () => {
        assert.equal(o.cli.exit, 0);
        assert.deepEqual(o.engine, [200]);
        assert.ok(o.subtitleMatches);
        assert.equal(after.revision, before.revision + 1);
        assert.deepEqual(o.after, o.before);
      };
    });
} catch (error) {
  report.fixture_error = clean(error.message).slice(0, 900);
  process.exitCode = 1;
} finally {
  writeFileSync(output + '/result.json', JSON.stringify(report, null, 2) + '\n');
}
