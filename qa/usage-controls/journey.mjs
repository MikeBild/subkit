import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';

const base = process.env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const stats = '/v1/stats/llm';
const price = '/v1/settings/tokens.prices';
const model = 'qa-control-meter';
const csvModel = 'qa, "Kosten" 東京';
const started = new Date().toISOString();
const receipts = [];
const cases = [];
const browserOps = [];
const expectations = {
  'usage-cancel-csv-export-before-confirming': [150, 157, 'Cancel closes the export dialog with no request or file. Reopening and confirming downloads a CSV whose two model values survive an independent parse.'],
  'usage-reconcile-automatic-and-named-person-cost': [82, 93, 'Person includes the cost of the named administrator and the automatic remainder. Both sum to the visible cost total.'],
  'usage-read-own-attribution-without-peer-access': [185, 194, 'A reader with stats:read can group its own person usage only. A second identity can read its own separate data. The restricted reader receives a documented forbidden response on the peer request.'],
  'usage-discard-unsaved-model-price-and-reopen': [138, 148, 'Cancel retains the independently persisted existing price. Reopening and explicitly saving sets the new rate and recalculates the report.'],
};
let browser;
let fixtureError;
let evidenceError;

function capture(owner, method, url, status, trace_id) {
  const parsed = new URL(url, base);
  const entry = { owner, method, path: parsed.pathname, status, trace_id };
  if (entry.path === stats) entry.query = Object.fromEntries(parsed.searchParams);
  receipts.push(entry);
  return entry;
}

async function call(path, { key, method = 'GET', body } = {}) {
  const response = await fetch(base + path, { method, headers: {
    'content-type': 'application/json', ...(key ? { authorization: 'Bearer ' + key } : {}),
  }, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(25000) });
  capture('HTTP', method, path, response.status, response.headers.get('x-trace-id'));
  return { status: response.status, data: await response.json() };
}

async function setup(path, options, status = 200) {
  const response = await call(path, options);
  assert.equal(response.status, status, path.split('?')[0]);
  return response.data;
}

function visible(page, id) {
  return page.getByTestId(id).filter({ visible: true }).first();
}

async function login(key) {
  const context = await browser.newContext({ locale: 'en-US', timezoneId: 'UTC',
    acceptDownloads: true, viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  page.on('response', response => {
    const url = new URL(response.url());
    const method = response.request().method();
    if ([stats, price].includes(url.pathname)) {
      browserOps.push(capture('Cockpit', method, url.href, response.status(), response.headers()['x-trace-id']));
    }
  });
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  await visible(page, 'auth-provider-api-key').click();
  const keyField = page.locator('input[name=api_key]').filter({ visible: true }).first();
  await keyField.fill(key);
  await keyField.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = visible(page, 'setup-skip');
  await visible(page, 'nav-usage').or(skip).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await visible(page, 'nav-usage').click();
  await visible(page, 'usage-tab-breakdown').click();
  await visible(page, 'usage-window-24h').click();
  await visible(page, 'usage-kpi-cost').waitFor();
  return page;
}

async function screen(page, name) {
  await page.screenshot({ path: 'evidence/' + name + '.png',
    mask: [page.locator('input,textarea,[contenteditable=true]'), page.getByText(/@example.test/)] });
}

async function check(id, run) {
  const [from, to, expected] = expectations[id];
  const observed = {};
  const entry = { id, expected, contract: `apps/engine/src/http/reference/usage-and-costs.en.md:${from}-${to}`, observed };
  cases.push(entry);
  try {
    await run(observed, () => { entry.checkpointReached = true; });
    entry.status = 'passed';
  } catch (error) {
    entry.status = entry.checkpointReached ? 'failed' : 'inconclusive';
    entry.assertion = error.message.replaceAll(base, '<loopback>');
  }
}

function verifyLog() {
  const events = readFileSync('engine.private.log', 'utf8').split('\n').flatMap(line => {
    let e;
    try { e = JSON.parse(line); } catch { return []; }
    if (e.module !== 'http' || e.ts < started || !/^[a-f0-9]{32}$/.test(e.trace_id ?? '') ||
        !['request.started', 'request.completed'].includes(e.action) || !e.path?.startsWith('/v1/')) return [];
    return [{ ts: e.ts, action: e.action, method: e.method, path: e.path, status: e.status,
      trace_id: e.trace_id, execution_id: e.execution_id ?? null }];
  });
  writeFileSync('evidence/engine-requests.jsonl', events.map(e => JSON.stringify(e)).join('\n') + '\n');
  for (const r of receipts) {
    const matching = events.filter(e => e.trace_id === r.trace_id && e.path === r.path && e.method === r.method);
    assert.deepEqual(matching.map(e => e.action), ['request.started', 'request.completed'], r.method + ' ' + r.path);
    assert.equal(matching[1].status, r.status);
    assert.ok(matching[0].ts <= matching[1].ts);
  }
  assert.equal(events.filter(e => e.action === 'request.completed' && e.path === price && e.method === 'PUT').length,
    receipts.filter(r => r.path === price && r.method === 'PUT').length);
}

try {
  const boot = await setup('/v1/bootstrap/complete', { method: 'POST', body: {
    token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'usage-controls@example.test',
    tenant_name: 'Synthetic Usage controls', llm_provider: 'mock', llm_api_key: 'mock',
  } });
  const admin = boot.api_key;
  const tenant = boot.tenant_id;
  const reader = await setup('/v1/identity/users', { key: admin, method: 'POST', body: {
    email: 'usage-reader@example.test', display_name: 'Synthetic Usage Reader', role: 'member', invite: {},
  } }, 201);
  await setup('/v1/identity/invites/redeem', { method: 'POST', body: { token: reader.invite.plaintext_token } });
  const role = await setup('/v1/rbac/roles', { key: admin, method: 'POST', body: { name: 'Usage reader' } }, 201);
  await setup('/v1/rbac/roles/' + role.id + '/permissions', { key: admin, method: 'POST', body: { permission: 'stats:read' } });
  await setup('/v1/rbac/users/' + reader.id + '/role', { key: admin, method: 'POST', body: { role_id: role.id } });
  const getKey = async user => (await setup('/v1/identity/api-keys', { key: admin, method: 'POST',
    body: { owner_kind: 'user', owner_id: user, name: 'Synthetic Usage key' } }, 201)).plaintext_key;
  const cockpitKey = await getKey(boot.user_id);
  const readerKey = await getKey(reader.id);
  const setting = price + '?tenant=' + tenant;
  await setup(setting, { key: admin, method: 'PUT', body: { value: [
    { model, input_per_mtok: 10, output_per_mtok: 20 },
    { model: csvModel, input_per_mtok: 10, output_per_mtok: 20 },
  ] } });
  const inside = new Date(Date.now() - 3 * 60000);
  const outside = new Date(Date.now() - 30 * 3600000);
  const ledger = [
    { model, user: boot.user_id, input: 100000, at: inside },
    { model: csvModel, user: null, input: 200000, at: inside },
    { model, user: reader.id, input: 400000, at: outside },
  ];
  const quote = value => "'" + value.replaceAll("'", "''") + "'";
  const sql = 'INSERT INTO llm_usage (tenant_id,user_id,actor_type,flow,model,prompt_tokens,completion_tokens,total_tokens,result,created_at,month_bucket) VALUES ' +
    ledger.map(row => '(' + [quote(tenant), row.user ? quote(row.user) : 'NULL', row.user ? "'user'" : "'system'", "'converse'", quote(row.model),
      row.input, '0', row.input, "'success'", quote(row.at.toISOString()), row.at.toISOString().slice(0, 7).replace('-', '')].join(',') + ')').join(',') + ';';
  execFileSync('docker', ['exec', '-i', process.env.QA_COMPOSE_PROJECT + '-postgres-1', 'psql',
    '-U', 'subkit', '-d', 'subkit', '-qAt', '-v', 'ON_ERROR_STOP=1'], { input: sql });
  const query = (extra = {}, hours = 24) => stats + '?' + new URLSearchParams({
    bucket: 'hour', tz: 'UTC', from: new Date(inside.getTime() - hours * 3600000 + 60000).toISOString(),
    to: new Date().toISOString(), ...extra,
  });
  browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM_EXECUTABLE });
  const page = await login(cockpitKey);

  await check('usage-cancel-csv-export-before-confirming', async (o, ready) => {
    const downloads = [];
    page.on('download', download => downloads.push(download.suggestedFilename()));
    async function open() {
      await visible(page, 'usage-settings-menu').click();
      await visible(page, 'usage-export').click();
      await visible(page, 'usage-export-dialog').waitFor();
    }
    await open();
    const traceStart = browserOps.length;
    await visible(page, 'usage-export-dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
    await visible(page, 'usage-export-dialog').waitFor({ state: 'hidden' });
    o.independent = await call(query(), { key: admin });
    o.cancelled_downloads = [...downloads];
    o.cancelled_export_requests = browserOps.slice(traceStart).filter(r =>
      r.path === stats && r.query.group_by?.includes('flow') && r.query.group_by?.includes('model'));
    await screen(page, 'usage-export-cancelled');
    await open();
    const [download] = await Promise.all([page.waitForEvent('download'), visible(page, 'usage-export-run').click()]);
    await download.saveAs('evidence/usage-export.csv');
    o.confirmed_download = download.suggestedFilename();
    o.parsed = JSON.parse(execFileSync('python3', ['-c',
      'import csv,json; print(json.dumps(list(csv.reader(open("evidence/usage-export.csv",encoding="utf-8-sig",newline="")))))'],
    { encoding: 'utf8' }));
    o.confirmed_export_requests = browserOps.slice(traceStart).filter(r =>
      r.path === stats && r.query.group_by?.includes('flow') && r.query.group_by?.includes('model'));
    await screen(page, 'usage-export-confirmed');
    ready();
    assert.equal(o.independent.status, 200);
    assert.deepEqual(o.cancelled_downloads, []);
    assert.deepEqual(o.cancelled_export_requests, []);
    assert.equal(o.confirmed_export_requests.length, 1);
    assert.equal(o.confirmed_export_requests[0].status, 200);
    assert.equal(o.parsed[0].length, 10);
    const empty = o.parsed.slice(1).filter(row => row[3] === '0');
    assert.equal(empty.length, 48);
    assert.ok(empty.every(row => row.length === 10 && row.slice(4, 8).every(value => value === '0')));
    assert.deepEqual(o.parsed.slice(1).filter(row => row[3] !== '0').map(row => [row[2],row[3],row[8],row[9]]).sort(),
      [[csvModel,'1','2','USD'],[model,'1','1','USD']].sort());
  });

  await check('usage-reconcile-automatic-and-named-person-cost', async (o, ready) => {
    await visible(page, 'usage-grouping').getByText('Person', { exact: true }).filter({ visible: true }).click();
    await visible(page, 'usage-breakdown').waitFor();
    o.independent = await call(query({ group_by: 'user' }), { key: admin });
    o.cockpit = await visible(page, 'usage-breakdown').innerText();
    o.total = await visible(page, 'usage-kpi-cost').innerText();
    o.queried = browserOps.filter(r => r.path === stats && r.query.group_by === 'user');
    await screen(page, 'usage-person-attribution');
    ready();
    assert.equal(o.independent.status, 200);
    assert.equal(o.independent.data.cost.amount, 3);
    assert.deepEqual(o.independent.data.groups.map(g => [g.key.user || null, g.cost.amount])
      .map(([id,cost]) => [id === boot.user_id ? 'administrator' : id ?? 'automatic',cost]).sort(),
      [['administrator',1],['automatic',2]]);
    assert.ok(o.queried.some(r => r.status === 200));
    assert.match(o.cockpit, /No person \(automatic\)/);
    assert.match(o.cockpit, /\$1\.00/);
    assert.match(o.cockpit, /\$2\.00/);
    assert.match(o.total, /\$3\.00/);
  });

  await check('usage-read-own-attribution-without-peer-access', async (o, ready) => {
    o.own = await call(query({ group_by: 'user', user_id: reader.id }, 48), { key: readerKey });
    o.refused = await call(query({ group_by: 'user', user_id: boot.user_id }, 48), { key: readerKey });
    o.peer = await call(query({ group_by: 'user', user_id: boot.user_id }, 48), { key: cockpitKey });
    ready();
    assert.equal(o.own.status, 200);
    assert.deepEqual(o.own.data.groups.map(g => [g.key.user, g.cost.amount]), [[reader.id,4]]);
    assert.equal(o.refused.status, 403);
    assert.equal(o.refused.data.code, 'forbidden');
    assert.match(o.refused.data.message, /stats:read:all/);
    assert.equal(o.peer.status, 200);
    assert.deepEqual(o.peer.data.groups.map(g => [g.key.user, g.cost.amount]), [[boot.user_id,1]]);
  });

  await check('usage-discard-unsaved-model-price-and-reopen', async (o, ready) => {
    await visible(page, 'usage-grouping').getByText('Model', { exact: true }).filter({ visible: true }).click();
    await visible(page, 'usage-breakdown').getByText(model, { exact: true }).filter({ visible: true }).click();
    const rate = async () => (await setup(setting, { key: admin })).value.find(row => row.model === model);
    o.before = await rate();
    const writes = () => browserOps.filter(r => r.path === price && r.method === 'PUT');
    const beforeWrites = writes().length;
    async function openAndPopulate() {
      await visible(page, 'usage-price-change').click();
      await page.locator('#usage-price-input').fill('30');
      await page.locator('#usage-price-output').fill('40');
    }
    await openAndPopulate();
    await visible(page, 'usage-price-dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
    await visible(page, 'usage-price-dialog').waitFor({ state: 'hidden' });
    o.after_cancel = await rate();
    o.cancel_writes = writes().slice(beforeWrites);
    await screen(page, 'usage-price-cancelled');
    await openAndPopulate();
    const [saved] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname === price && r.request().method() === 'PUT'),
      visible(page, 'usage-price-save').click(),
    ]);
    await visible(page, 'usage-price-dialog').waitFor({ state: 'hidden' });
    o.save_status = saved.status();
    o.save_target = Object.fromEntries(new URL(saved.url()).searchParams);
    o.save_request = saved.request().postDataJSON();
    o.save_response = await saved.json();
    o.after_save = await rate();
    o.after_cost = (await setup(query(), { key: admin })).cost.amount;
    await screen(page, 'usage-price-saved-after-cancel');
    await new Promise(resolve => setTimeout(resolve, 5000));
    o.delayed_rate = await rate();
    o.delayed_cost = (await setup(query(), { key: admin })).cost.amount;
    await page.reload({ waitUntil: 'domcontentloaded' });
    o.reopened_total = await visible(page, 'usage-kpi-cost').innerText();
    await screen(page, 'usage-price-reopened-after-cancel');
    ready();
    assert.deepEqual(o.after_cancel, o.before);
    assert.deepEqual(o.cancel_writes, []);
    assert.equal(o.save_status, 200);
    assert.equal(writes().length - beforeWrites, 1);
    assert.equal(o.before.input_per_mtok, 10);
    assert.equal(o.after_save.input_per_mtok, 30);
    assert.equal(o.after_save.output_per_mtok, 40);
    assert.equal(o.after_cost, 5);
  });
} catch (error) {
  fixtureError = String(error.message).replaceAll(base, '<loopback>');
} finally {
  if (browser) await browser.close();
  try { verifyLog(); } catch (error) { evidenceError = String(error.message); }
  writeFileSync('evidence/result.json', JSON.stringify({ started, ended: new Date().toISOString(),
    release: process.env.QA_RELEASE_TAG, engine_sha256: process.env.QA_SIGNED_ENGINE_SHA,
    cases, fixtureError, evidenceError, receipts }, null, 2) + '\n');
  if (fixtureError || evidenceError || cases.length !== Object.keys(expectations).length ||
      cases.some(row => row.status !== 'passed')) process.exitCode = 1;
}
