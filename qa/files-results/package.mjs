import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const { QA_SOURCE_BASE, QA_TARGET_BASE, QA_RUNTIME, QA_PORTABILITY_OUTPUT, QA_CLI } = process.env;
const bases = { source: QA_SOURCE_BASE, target: QA_TARGET_BASE };
for (const base of Object.values(bases)) assert.equal(new URL(base).hostname, '127.0.0.1');
const output = QA_PORTABILITY_OUTPUT;
const started = Date.now();
const receipts = [];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const result = {
  status: 'inconclusive',
  expected: {
    contract: 'apps/engine/src/http/reference/use-the-subkit-cli-on-your-machine.en.md:109-151',
    effect: 'Files > filtered category > Export as package preselects that category. Import transfers the selected file bytes, excluding the file in the other category.',
  },
};
let browser;
const observed = result.observed = {};
const category = 'dispatch-north';
const other = 'dispatch-south';
const marker = randomUUID();
const files = [
  { category, filename: 'Nord – Zürich.txt', bytes: Buffer.from('north ' + marker) },
  { category: other, filename: 'Süd – 東京.txt', bytes: Buffer.from('south ' + marker) },
];

function receipt(role, method, url, status, traceId) {
  const path = new URL(url, bases[role]).pathname;
  receipts.push({ role, method, path, status, traceId });
}

async function request(role, path, { key, body, method = body ? 'POST' : 'GET', expected, bytes } = {}) {
  const response = await fetch(bases[role] + path, {
    method, headers: { ...(key && { authorization: 'Bearer ' + key }), ...(body && {'content-type': 'application/json'}) },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000),
  });
  receipt(role, method, path, response.status, response.headers.get('x-trace-id'));
  if (expected !== undefined) assert.equal(response.status, expected, path);
  return bytes ? Buffer.from(await response.arrayBuffer()) : response.json();
}

async function bootstrap(role, token) {
  return request(role, '/v1/bootstrap/complete', { expected: 200, body: {
    token, admin_email: `owner-${role}@example.test`, tenant_name: `Synthetic dispatch ${role}`,
    llm_provider: 'mock', llm_api_key: 'mock',
  } });
}

async function login(role, owner) {
  const key = await request(role, '/v1/identity/api-keys', { key: owner.api_key, expected: 201, body: {
    owner_kind: 'user', owner_id: owner.user_id, name: 'Cockpit package fixture',
  } });
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1440, height: 940 } });
  page.setDefaultTimeout(15000);
  await page.goto(bases[role]);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name="api_key"]');
  await field.fill(key.plaintext_key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = page.getByTestId('setup-skip').filter({ visible: true }).first();
  const nav = page.getByTestId('nav-settings').filter({ visible: true }).first();
  await nav.or(skip).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  return page;
}

async function buttonResponse(role, page, path, act) {
  const [response] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && new URL(r.url()).pathname === path),
    act(),
  ]);
  receipt(role, 'POST', path, response.status(), (await response.allHeaders())['x-trace-id']);
  return { status: response.status(), request: response.request().postDataJSON(), body: await response.json() };
}

const screenshot = (page, name) => page.screenshot({ path: `${output}/${name}.png`, animations: 'disabled',
  mask: [page.locator('input[name="api_key"]'), page.getByText(/@example\.test/).filter({ visible: true })],
});

function persist() {
  const finished = Date.now();
  const events = [];
  for (const role of Object.keys(bases)) {
    const log = readFileSync(`${QA_RUNTIME}/${role}/engine.private.log`, 'utf8');
    for (const line of log.split('\n')) {
      let event;
      try { event = JSON.parse(line); } catch { continue; }
      const instant = Date.parse(event.ts);
      if (event.action === 'request.completed' && event.module === 'http' && instant >= started && instant <= finished) {
        events.push({ role, timestamp: event.ts, method: event.method, path: event.path,
          status: event.status, traceId: event.trace_id, execution_id: event.execution_id ?? null });
      }
    }
  }
  const proof = [];
  result.unmatched = [];
  for (const item of receipts) {
    const match = events.filter(event => item.traceId && item.traceId === event.traceId &&
      item.role === event.role && item.method === event.method && item.path === event.path && item.status === event.status);
    if (match.length === 1) proof.push(match[0]);
    else result.unmatched.push(item);
  }
  if (result.unmatched.length) result.status = 'inconclusive';
  result.started = new Date(started).toISOString();
  result.finished = new Date(finished).toISOString();
  result.receipts = receipts;
  writeFileSync(output + '/engine-requests.jsonl', proof.map(row => JSON.stringify(row)).join('\n') + '\n');
  writeFileSync(output + '/result.json', JSON.stringify(result, null, 2) + '\n');
}

try {
  const source = await bootstrap('source', process.env.QA_SOURCE_BOOTSTRAP);
  const target = await bootstrap('target', process.env.QA_TARGET_BOOTSTRAP);
  assert.notEqual(source.tenant_id, target.tenant_id);
  assert.ok(QA_CLI);
  for (const file of files) {
    const created = await request('source', '/v1/files/inline', { key: source.api_key, body: {
      filename: file.filename, content_type: 'text/plain', content_base64: file.bytes.toString('base64'),
    } });
    assert.ok(created.id, 'source upload returned file id');
    const patched = await request('source', '/v1/files/' + created.id, { method: 'PATCH', key: source.api_key,
      expected: 200, body: { category: file.category } });
    assert.equal(patched.category, file.category);
    const original = await request('source', '/v1/files/' + created.id + '/content',
      { key: source.api_key, expected: 200, bytes: true });
    assert.deepEqual(original, file.bytes);
  }
  const inventory = async () => (await request('target', '/v1/files', { key: target.api_key, expected: 200 })).items;
  observed.before = await inventory();
  assert.equal(observed.before.length, 0);
  browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM, args: ['--no-proxy-server'] });
  const page = await login('source', source);
  await page.goto(QA_SOURCE_BASE + '/cockpit/files');
  await page.getByText(files[0].filename, { exact: true }).first().waitFor();
  await page.getByText(files[1].filename, { exact: true }).first().waitFor();
  await page.goto(QA_SOURCE_BASE + '/cockpit/files?category=' + category);
  await page.getByText(files[0].filename, { exact: true }).first().waitFor();
  assert.equal(await page.getByText(files[1].filename, { exact: true }).count(), 0);
  await page.getByTestId('kn-menu').click();
  await page.getByTestId('file-package-export').click();
  const selected = page.getByTestId('settings-packages-category-' + category);
  await page.getByTestId('settings-packages-export-run').waitFor();
  observed.prefilled = await selected.count() === 1 && await selected.isChecked();
  await screenshot(page, 'filtered-export-selection');
  observed.export = await buttonResponse('source', page, '/v1/packages/export',
    () => page.getByTestId('settings-packages-export-run').click());
  const exported = observed.export.body;
  if (!exported.file_id) {
    await screenshot(page, 'filtered-export-refused');
    result.status = 'failed';
  } else {
    await page.getByTestId('settings-packages-export-result').waitFor();
    await screenshot(page, 'filtered-export-result');
    const archive = await request('source', '/v1/packages/archives/' + exported.file_id,
      { key: source.api_key, expected: 200, bytes: true });
    observed.archive_sha256 = hash(archive);
    const targetPage = await login('target', target);
    await targetPage.goto(QA_TARGET_BASE + '/cockpit/files');
    await targetPage.getByTestId('kn-menu').click();
    await targetPage.getByTestId('file-package-import').click();
    const [preview] = await Promise.all([
      targetPage.waitForResponse(r => new URL(r.url()).pathname === '/v1/packages/import/preview' && r.request().method() === 'POST'),
      targetPage.getByTestId('settings-packages-import-drop').locator('input[type="file"]').setInputFiles({
        name: 'dispatch.zip', mimeType: 'application/zip', buffer: archive,
      }),
    ]);
    receipt('target', 'POST', preview.url(), preview.status(), (await preview.allHeaders())['x-trace-id']);
    observed.preview = { http: preview.status(), body: await preview.json() };
    await targetPage.getByTestId('settings-packages-preview').first().waitFor();
    observed.apply = await buttonResponse('target', targetPage, '/v1/packages/import/apply',
      () => targetPage.getByTestId('settings-packages-preview-apply').click());
    await targetPage.getByTestId('settings-packages-result').waitFor();
    await screenshot(targetPage, 'filtered-package-import-result');
    observed.after = (await inventory()).map(({ id, filename, content_type }) => ({ id, filename, content_type }));
    const landed = observed.after.find(file => file.filename === files[0].filename);
    if (landed) {
      const raw = await request('target', '/v1/files/' + landed.id + '/content',
        { key: target.api_key, expected: 200, bytes: true });
      observed.landed_sha256 = hash(raw);
    }
    observed.expected_sha256 = hash(files[0].bytes);
    result.status = observed.prefilled && exported.items_summary.file === 1 &&
      observed.after.every(file => file.filename !== files[1].filename) &&
      observed.landed_sha256 === observed.expected_sha256 ? 'passed' : 'failed';
  }
} catch (error) {
  result.blocker = String(error.message).slice(0, 450);
} finally {
  await browser?.close();
  await new Promise(resolve => setTimeout(resolve, 150));
  persist();
}
process.exitCode = result.status === 'passed' ? 0 : 1;
