import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {appendFileSync, readFileSync, writeFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {writeEngineRequestProof} from '../engine-request-proof.mjs';
import { allowWorkspaceEgressWithKey } from '../../lib/workspace-egress.mjs';

const base = process.env.QA_BASE;
const output = process.env.QA_HISTORY_OUTPUT;
const conflictMode = process.env.QA_FILE_RESTORE_CONFLICT === '1';
const resultRangeMode = process.env.QA_RESULT_DOWNLOAD_RANGE === '1';
const resultDownloadMode = process.env.QA_RESULT_DOWNLOAD_ATTRIBUTION === '1' || resultRangeMode;
const retiredAttachmentMode = process.env.QA_WORKFLOW_RETIRED_ATTACHMENT === '1';
const generatedReceipt = Buffer.from('dispatch,status\nROUTE-21,accepted\n');
assert.equal(new URL(base).hostname, '127.0.0.1');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const original = Buffer.from('Dispatch routing plan\nCafé loading bay: east.\n');
const replacement = Buffer.from('Dispatch routing plan\nCafé loading bay: west.\n');
const redact = text => String(text).replaceAll(/[a-f0-9-]{36}/g, ':id').replaceAll(/127\.0\.0\.1:\d+/g, 'loopback');
const record = (event, details) => appendFileSync(output + '/runtime.jsonl',
  JSON.stringify({event, at: new Date().toISOString(), ...details}) + '\n');
let admin, browser;
const received = [];
const receiver = createServer(async (req, res) => {
  try {
    assert.equal(req.method + ' ' + req.url, resultDownloadMode ? 'POST /artifact' : 'POST /dispatch');
    const chunks = [];
    let size = 0;
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 4096) throw new Error('Fixture is too large');
      chunks.push(chunk);
    }
    const data = await new Response(Buffer.concat(chunks), {
      headers: {'content-type': req.headers['content-type']},
    }).formData();
    const file = data.get('plan');
    const bytes = Buffer.from(await file.arrayBuffer());
    const receipt = {sha256: digest(bytes), bytes: bytes.length, filename: file.name};
    received.push(receipt);
    record('receiver', {status: 201, ...receipt});
    if (resultDownloadMode) {
      res.writeHead(200, {'content-type': 'text/csv', 'content-disposition': 'attachment; filename="generated-dispatch.csv"',
        'content-length': generatedReceipt.length, connection: 'close'}).end(generatedReceipt);
      return;
    }
    res.writeHead(201, {'content-type': 'application/json', connection: 'close'});
    res.end(JSON.stringify(receipt));
  } catch (error) {
    record('receiver', {status: 422, error: redact(error.message)});
    res.writeHead(422, {connection: 'close'}).end();
  }
});
await new Promise(resolve => receiver.listen(0, '127.0.0.1', resolve));
async function api(method, path, payload, status) {
  const resp = await fetch(base + path, {
    method, redirect: 'error', signal: AbortSignal.timeout(30000),
    headers: {'content-type': 'application/json', ...(admin && {authorization: 'Bearer ' + admin})},
    ...(payload !== undefined && {body: JSON.stringify(payload)}),
  });
  const body = await resp.json().catch(() => ({}));
  record('http', {method, route: redact(path), status: resp.status, code: body.code});
  if (status !== undefined) assert.equal(resp.status, status, redact(path) + ' ' + body.code);
  return {status: resp.status, body};
}
async function cli(args, label, key = admin) {
  const outcome = await new Promise((resolve, reject) => {
    const command = spawn(process.env.QA_HISTORY_CLI, args, {
      env: {PATH: process.env.PATH, HOME: process.cwd() + '/home',
        SUBKIT_ENGINE_URL: base, SUBKIT_API_KEY: key}, timeout: 40000,
    });
    let stdout = '', stderr = '';
    command.stdout.on('data', data => stdout += data);
    command.stderr.on('data', data => stderr += data);
    command.on('error', reject);
    command.on('close', exit => resolve({exit, stdout, stderr}));
  });
  let value;
  try { value = JSON.parse(outcome.stdout); } catch { value = {}; }
  record('cli', {label, exit: outcome.exit, status: value.status, execution: value.execution_id,
    diagnostic: redact(outcome.stderr).trim().slice(0, 600)});
  return {exit: outcome.exit, value, stdout: outcome.stdout};
}
async function save(definition) {
  const file = definition.slug + '.json';
  writeFileSync(file, JSON.stringify(definition));
  const result = await cli(['workflows', 'create', '--file', file, '--skip-checks'], 'create ' + definition.slug);
  assert.equal(result.exit, 0);
  return (await api('GET', '/v1/workflows/' + result.value.id, undefined, 200)).body;
}
async function approval(page, csrf, workflow) {
  const path = '/v1/workflows/' + workflow.id;
  const preview = (await api('GET', path + '/versions/' + workflow.current_version_id +
    '/authority-preview?environment=dev', undefined, 200)).body;
  record('review', {workflow: workflow.slug, version: workflow.current_version_id,
    calls: preview.manifest.calls?.map(call => ({
      step_id: call.step_id, workflow_id: call.workflow_id, workflow_version_id: call.workflow_version_id,
    })), issues: preview.manifest.issues?.map(issue => issue.code)});
  const response = await page.evaluate(async ({path, csrf, data}) => {
    const response = await fetch(path, {method: 'POST',
      headers: {'Content-Type': 'application/json', 'x-subkit-csrf': csrf}, body: JSON.stringify(data)});
    const body = await response.json();
    return {status: response.status, id: body.id, code: body.code};
  }, {path: path + '/execution-authorities', csrf, data: {
    workflow_version_id: workflow.current_version_id, execution_environment: 'dev',
    expected_manifest_digest: preview.digest, valid_from: preview.suggested_bounds.valid_from,
    valid_until: new Date(Date.now() + 1800000).toISOString(), max_runs: 10, start_run: false,
  }});
  record('approval', {workflow: workflow.slug, ...response});
  assert.equal(response.status, 201);
  assert.match(response.id, /^[a-f0-9-]{36}$/);
  return response.id;
}
async function issueKey(id, name) {
  return (await api('POST', '/v1/identity/api-keys', {
    owner_kind: 'user', owner_id: id, name, expires_at: new Date(Date.now() + 3600000).toISOString(),
  }, 201)).body.plaintext_key;
}

async function readFile(reader, path, expected) {
  const response = await fetch(base + path, {headers: {authorization: 'Bearer ' + reader}});
  const bytes = Buffer.from(await response.arrayBuffer());
  const actual = {status: response.status, sha256: digest(bytes), bytes: bytes.length};
  record('independent-file-read', {route: redact(path), ...actual});
  assert.equal(response.status, 200);
  assert.deepEqual(bytes, expected);
  return actual;
}

async function run(workflow, authority, expected) {
  const before = received.length;
  const response = await fetch(base + '/v1/executions', {
    method: 'POST', signal: AbortSignal.timeout(30000),
    headers: {authorization: 'Bearer ' + admin, 'content-type': 'application/json', 'x-subkit-environment': 'dev'},
    body: JSON.stringify({source: 'saved', workflow_id: workflow.id, execution_authority_id: authority, input: {}}),
  });
  const result = await response.json();
  record('saved-run', {http: response.status, status: result.status, execution: result.execution_id,
    code: result.code ?? result.error?.code, steps: result.steps?.map(s => ({key: s.step_key, status: s.status, code: s.error?.code}))});
  assert.equal(response.status, 200);
  assert.equal(result.status, 'succeeded');
  assert.equal(received.length, before + 1);
  assert.equal(received.at(-1).sha256, digest(expected));
  const current = (await api('GET', '/v1/workflows/' + workflow.id, undefined, 200)).body;
  assert.equal(current.current_version_id, workflow.current_version_id);
  return {execution: result.execution_id, traceId: response.headers.get('x-trace-id'),
    workflow_version: current.current_version_id, receiver: received.at(-1)};
}

try {
  const boot = (await api('POST', '/v1/bootstrap/complete', {
    token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'dispatch-owner@subkit-qa.example',
    tenant_name: 'Synthetic dispatch office', llm_provider: 'mock', llm_api_key: 'mock',
  }, 200)).body;
  admin = boot.api_key;
  const member = (await api('POST', '/v1/identity/users', {
    email: 'dispatch-reader@subkit-qa.example', display_name: 'Dispatch reader', role: 'member', invite: {},
  }, 201)).body;
  await api('POST', '/v1/identity/invites/redeem', {token: member.invite.plaintext_token}, 200);
  const reader = await issueKey(member.id, 'Dispatch reader');
  admin = await issueKey(boot.user_id, 'Dispatch owner');
  await allowWorkspaceEgressWithKey(base, admin);
  await api('PUT', '/v1/settings/egress.mode', {value: 'permissive'}, 200);
  const connector = (await api('POST', '/v1/connectors', {
    name: 'Synthetic dispatch intake', slug: 'dispatch-intake', driver: 'http', environment: 'dev',
    base_url: 'http://127.0.0.1:' + receiver.address().port, auth_type: 'none',
  }, 201)).body;
  writeFileSync('dispatch-east.txt', original);
  const upload = await cli(['files', 'upload', 'dispatch-east.txt', '--json'], 'seed dispatch file');
  assert.equal(upload.exit, 0);
  const id = upload.value.id;
  assert.match(id, /^fid_[0-9a-f-]{36}$/);
  const route = '/v1/files/' + id;
  const workflow = await save({
    name: 'Send dispatch plan', slug: 'send-dispatch-plan',
    steps: [{id: 'send', kind: 'request', connector_id: connector.id, method: 'POST', path: resultDownloadMode ? '/artifact' : '/dispatch',
      multipart: [{name: 'plan', file: {$file: id}}], boundary: {variables: {}, max_body_bytes: 2048, max_calls: 1}}],
  });
  record('stable-reference', {file: id, workflow: workflow.id, version: workflow.current_version_id});
  const {chromium} = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');
  browser = await chromium.launch({executablePath: process.env.QA_CHROMIUM ?? '/usr/bin/chromium'});
  const page = await browser.newPage({viewport: {width: 1280, height: 820}, reducedMotion: 'reduce'});
  page.setDefaultTimeout(12000);
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(admin);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = page.getByTestId('setup-skip');
  if (await skip.waitFor({timeout: 4000}).then(() => true, () => false)) await skip.click();
  const csrf = await page.evaluate(async () => (await (await fetch('/v1/cockpit/bootstrap')).json()).csrf_token);
  const authority = await approval(page, csrf, workflow);
  if (resultDownloadMode) {
    const startedAt = Date.now();
    const response = await fetch(base + '/v1/executions', {
      method: 'POST', signal: AbortSignal.timeout(30000),
      headers: {authorization: 'Bearer ' + admin, 'content-type': 'application/json', 'x-subkit-environment': 'dev'},
      body: JSON.stringify({source: 'saved', workflow_id: workflow.id, execution_authority_id: authority,
        input: {dispatch_attachment: {$file: id}}}),
    });
    assert.equal(response.status, 200);
    const execution = await response.json();
    assert.equal(execution.status, 'succeeded');
    assert.deepEqual(received.map(receipt => receipt.sha256), [digest(original)]);
    const resultId = execution.execution_id;
    const get = await fetch(base + '/v1/executions/' + resultId, {headers: {authorization: 'Bearer ' + reader}});
    assert.equal(get.status, 200);
    const detail = await get.json();
    assert.equal(detail.input.dispatch_attachment.$file, id);
    const produced = [...new Set(JSON.stringify(execution).match(/fid_[a-f0-9-]{36}/g))].filter(file => file !== id);
    assert.equal(produced.length, 1);
    const file = produced[0];
    const producedBytes = await readFile(reader, '/v1/files/' + file + '/content', generatedReceipt);
    const usage = (await api('GET', '/v1/files/' + file + '/usage', undefined, 200)).body;
    assert.ok(usage.other_links.some(link => link.resource_type === 'workflow_run' && link.id === resultId));
    if (resultRangeMode) {
      const filePath = '/v1/files/' + file + '/content';
      const whole = await fetch(base + filePath, {headers: {authorization: 'Bearer ' + reader}});
      assert.equal(whole.status, 200);
      assert.equal(whole.headers.get('accept-ranges'), 'bytes');
      const receivedWhole = Buffer.from(await whole.arrayBuffer());
      assert.deepEqual(receivedWhole, generatedReceipt);
      const length = receivedWhole.length;
      const start = length - 12;
      const tail = receivedWhole.subarray(start);
      async function range(spec) {
        const r = await fetch(base + filePath, {headers: {authorization: 'Bearer ' + reader, Range: 'bytes=' + spec}});
        const data = Buffer.from(await r.arrayBuffer());
        const code = r.status === 416 ? JSON.parse(data.toString()).code : null;
        return {status: r.status, code, digest: digest(data), length: data.length,
          contentRange: r.headers.get('content-range'), bytes: data};
      }
      const bounded = await range(start + '-' + (length - 1));
      assert.equal(bounded.status, 206);
      assert.deepEqual(bounded.bytes, tail);
      const invalid = await range(length + '-' + (length + 500));
      assert.equal(invalid.status, 416);
      assert.equal(invalid.code, 'range_not_satisfiable');
      const overEnd = await range(start + '-' + (length + 500));
      const promisedRange = 'bytes ' + start + '-' + (length - 1) + '/' + length;
      const validTail = overEnd.status === 206 && overEnd.contentRange === promisedRange && overEnd.bytes.equals(tail);
      const expected = {status: 206, contentRange: promisedRange, bytes: tail.length, sha256: digest(tail)};
      const summary = ({bytes, ...metadata}) => metadata;
      const traceId = response.headers.get('x-trace-id');
      assert.ok(traceId);
      writeEngineRequestProof(output, startedAt, [
        {method: 'POST', path: '/v1/executions', status: 200, execution: resultId, traceId},
        {method: 'GET', path: '/v1/executions/' + resultId, status: 200, execution: resultId},
        {method: 'GET', path: filePath, status: 200, execution: resultId, count: 2},
        {method: 'GET', path: filePath, status: 206, execution: resultId, count: overEnd.status === 206 ? 2 : 1},
        {method: 'GET', path: filePath, status: 416, execution: resultId, count: overEnd.status === 416 ? 2 : 1},
        ...([206,416].includes(overEnd.status) ? [] : [{method: 'GET', path: filePath, status: overEnd.status, execution: resultId}]),
      ]);
      const result = {id: 'result-downloader-retrieves-valid-tail-when-requested-end-exceeds-eof',
        status: validTail ? 'passed' : 'failed', expected,
        actual: {execution: resultId, file, total: length, acceptRanges: whole.headers.get('accept-ranges'),
          requested: 'bytes=' + start + '-' + (length + 500),
          inBoundsControl: summary(bounded), outsideStartControl: summary(invalid), tail: summary(overEnd)}};
      writeFileSync(output + '/result.json', JSON.stringify(result, null, 2) + '\n');
      if (result.status === 'failed') process.exitCode = 1;
    } else {
    const cliGet = await cli(['executions', 'get', resultId], 'read completed execution as member', reader);
    assert.equal(cliGet.exit, 0);
    const outputListing = (cliGet.stdout.split('Output files:')[1] ?? '').trim().split('\n').filter(Boolean);
    const download = await cli(['files', 'download', file], 'download independently identified result', reader);
    assert.equal(download.exit, 0);
    const disk = readFileSync('generated-dispatch.csv');
    assert.deepEqual(disk, generatedReceipt);
    writeEngineRequestProof(output, startedAt, [
      {method: 'POST', path: '/v1/executions', status: 200, execution: resultId},
      {method: 'GET', path: '/v1/executions/' + resultId, status: 200, execution: resultId, count: 2},
      {method: 'GET', path: '/v1/files/' + file + '/content', status: 200, execution: resultId, count: 2},
      {method: 'GET', path: '/v1/files/' + file + '/usage', status: 200, execution: resultId},
    ]);
    const result = {
      id: 'cli-result-download-list-distinguishes-uploaded-input',
      status: outputListing.some(line => line.includes(id)) || !outputListing.some(line => line.includes(file))
        ? 'failed' : 'passed',
      expected: 'The CLI Output files section lists the generated receipt and excludes the supplied attachment.',
      actual: { inputFile: id, producedFile: file, execution: resultId, inputReceiver: received[0],
        producedBytes, downloadFilename: 'generated-dispatch.csv', diskSha256: digest(disk), outputListing },
    };
    writeFileSync(output + '/result.json', JSON.stringify(result, null, 2) + '\n');
    if (result.status === 'failed') process.exitCode = 1;
    }
  } else if (retiredAttachmentMode) {
    const startedAt = Date.now();
    const baseline = await run(workflow, authority, original);
    const baselinePath = '/v1/executions/' + baseline.execution;
    const initial = await fetch(base + baselinePath, {headers: {authorization: 'Bearer ' + reader}});
    assert.equal(initial.status, 200);
    assert.equal((await initial.json()).status, 'succeeded');
    assert.equal((await cli(['files', 'delete', id, '--force'], 'retire the synthetic dispatch attachment')).exit, 0);
    const inventory = await fetch(base + '/v1/files?limit=100', {headers: {authorization: 'Bearer ' + reader}});
    assert.equal(inventory.status, 200);
    assert.equal((await inventory.json()).items.some(file => file.id === id), false);
    const metadata = (await api('GET', route)).body;
    const receiverCountBefore = received.length;
    const response = await fetch(base + '/v1/executions', {
      method: 'POST', signal: AbortSignal.timeout(30000),
      headers: {authorization: 'Bearer ' + admin, 'content-type': 'application/json', 'x-subkit-environment': 'dev'},
      body: JSON.stringify({source: 'saved', workflow_id: workflow.id, execution_authority_id: authority, input: {}}),
    });
    const retry = await response.json();
    assert.equal(response.status, 200);
    assert.ok(retry.execution_id && retry.execution_id !== baseline.execution);
    const retryPath = '/v1/executions/' + retry.execution_id;
    const readback = await fetch(base + retryPath, {headers: {authorization: 'Bearer ' + reader}});
    assert.equal(readback.status, 200);
    const detail = await readback.json();
    assert.equal(detail.workflow_version_id, baseline.workflow_version);
    const steps = (await api('GET', retryPath + '/steps', undefined, 200)).body.items
      .map(step => ({id: step.step_key, status: step.status, code: step.error?.code ?? null}));
    const delivered = received.slice(receiverCountBefore);
    const traceId = response.headers.get('x-trace-id');
    assert.ok(baseline.traceId && traceId);
    writeEngineRequestProof(output, startedAt, [
      {method: 'POST', path: '/v1/executions', status: 200, execution: baseline.execution, traceId: baseline.traceId},
      {method: 'GET', path: baselinePath, status: 200, execution: baseline.execution},
      {method: 'DELETE', path: route, status: 204, execution: retry.execution_id},
      {method: 'GET', path: '/v1/files', status: 200, execution: retry.execution_id},
      {method: 'POST', path: '/v1/executions', status: 200, execution: retry.execution_id, traceId},
      {method: 'GET', path: retryPath, status: 200, execution: retry.execution_id},
      {method: 'GET', path: retryPath + '/steps', status: 200, execution: retry.execution_id},
    ]);
    const additionalDelivery = delivered.some(receipt => receipt.sha256 === digest(original));
    const refused = detail.status === 'failed' && steps.some(step => step.status === 'failed' && step.code);
    const result = {
      id: 'workflow-keeps-retired-attachment-out-of-a-later-delivery',
      status: additionalDelivery ? 'failed' : refused && delivered.length === 0 ? 'passed' : 'inconclusive',
      expected: 'The saved workflow cannot deliver the retired attachment after deletion.',
      actual: { baseline, retired: {id, listed: false, metadataDeletedAt: metadata.deleted_at ?? null},
        retry: {id: retry.execution_id, status: detail.status, steps}, receivedAfterDeletion: delivered },
    };
    writeFileSync(output + '/result.json', JSON.stringify(result, null, 2) + '\n');
    if (result.status !== 'passed') process.exitCode = 1;
  } else {
  const baseline = await run(workflow, authority, original);
  await readFile(reader, route + '/content', original);

  await page.goto(base + '/cockpit/files/' + id);
  await page.getByRole('heading', {name: 'dispatch-east.txt', exact: true}).waitFor();
  await page.getByRole('button', {name: 'More actions', exact: true}).click();
  const [chooser] = await Promise.all([
    page.waitForEvent('filechooser'), page.getByTestId('kn-files-replace').click(),
  ]);
  await chooser.setFiles({name: 'dispatch-west.txt', mimeType: 'text/plain', buffer: replacement});
  const [replace] = await Promise.all([
    page.waitForResponse(r => new URL(r.url()).pathname === route + '/replace' && r.request().method() === 'POST'),
    page.getByTestId('kn-files-replace-confirm').click(),
  ]);
  record('cockpit-replace', {status: replace.status(), sameReference: page.url().includes(id)});
  assert.ok(replace.ok());
  await page.getByRole('heading', {name: 'dispatch-west.txt', exact: true}).waitFor();
  const replaced = await run(workflow, authority, replacement);
  const currentReplacement = await readFile(reader, route + '/content', replacement);
  const firstHistory = await readFile(reader, route + '/versions/1/content', original);
  record('goal', {id: 'cockpit-file-replace-stable-workflow', status: 'passed',
    expected: 'Same saved workflow and file reference send replacement bytes while the original remains in history.',
    actual: {baseline, replaced, currentReplacement, firstHistory}});

  await page.getByTestId('kn-tab-usage').click();
  const usageSelected = await page.getByTestId('kn-tab-usage').getAttribute('aria-selected');
  assert.equal(usageSelected, 'true');
  const usage = await page.getByRole('tabpanel').innerText();
  await page.screenshot({path: output + '/usage.png', animations: 'disabled'});
  await page.getByTestId('kn-tab-versions').click();
  await page.getByTestId('kn-version-1').click();
  const historical = page.getByTestId('kn-version-sheet');
  await historical.getByText('Café loading bay: east.', {exact: false}).first().waitFor();
  await page.screenshot({path: output + '/versions.png', animations: 'disabled'});
  const documented = /\bReplaced\b/i.test(usage);
  record('goal', {id: 'cockpit-file-documented-restore-navigation',
    status: documented ? 'passed' : 'failed',
    expected: 'The released guide directs the user to earlier versions under Usage → Replaced.',
    actual: {usageSelected, usage, versionsTab: 'Versions', historicalRestoreVisible: await page.getByTestId('kn-version-restore').isVisible()}});
  page.on('response', response => {
    const path = new URL(response.url()).pathname;
    if (path.includes('/versions/') && path.endsWith('/restore')) {
      record('restore-response', {route: redact(path), method: response.request().method(), status: response.status()});
    }
  });
  async function confirmHistoricalRestore() {
    await page.getByTestId('kn-version-restore').click();
    const [response] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname.endsWith(route + '/versions/1/restore') && r.request().method() === 'POST'),
      page.getByTestId('kn-restore-confirm-confirm').click(),
    ]);
    return response;
  }
  let refusal, retiredTwin;
  if (conflictMode) {
    writeFileSync('dispatch-synthetic-twin.txt', original);
    const twin = await cli(['files', 'upload', 'dispatch-synthetic-twin.txt', '--json'], 'create live file with historical bytes');
    assert.equal(twin.exit, 0);
    assert.notEqual(twin.value.id, id);
    const twinPath = '/v1/files/' + twin.value.id;
    const twinContent = await readFile(reader, twinPath + '/content', original);
    const before = (await api('GET', route + '/versions', undefined, 200)).body.items.map(v => v.version);
    const response = await confirmHistoricalRestore();
    const error = await response.json();
    const after = (await api('GET', route + '/versions', undefined, 200)).body.items.map(v => v.version);
    refusal = {
      status: response.status(), code: error.code, before, after, twinContent,
      retained: await readFile(reader, route + '/content', replacement),
      historical: await readFile(reader, route + '/versions/1/content', original),
    };
    record('restore-conflict', refusal);
    assert.equal(refusal.status, 409);
    assert.equal(refusal.code, 'duplicate_content');
    assert.deepEqual(after, before);
    await page.screenshot({path: output + '/restore-refused.png', animations: 'disabled'});
    assert.equal((await cli(['files', 'delete', twin.value.id, '--force'], 'remove synthetic duplicate')).exit, 0);
    const inventoryResponse = await fetch(base + '/v1/files?limit=100', {headers: {authorization: 'Bearer ' + reader}});
    assert.equal(inventoryResponse.status, 200);
    const inventory = await inventoryResponse.json();
    const twinMetadata = await api('GET', twinPath);
    retiredTwin = { id: twin.value.id, listed: inventory.items.some(file => file.id === twin.value.id),
      metadataStatus: twinMetadata.status, deletedAt: twinMetadata.body.deleted_at ?? null };
    assert.equal(retiredTwin.listed, false);
    record('twin-retirement', retiredTwin);
    await page.reload();
    await page.getByTestId('kn-tab-versions').click();
    await page.getByTestId('kn-version-1').click();
  }
  const restore = await confirmHistoricalRestore();
  record('cockpit-restore', {status: restore.status()});
  if (conflictMode && !restore.ok()) {
    const error = await restore.json();
    const history = (await api('GET', route + '/versions', undefined, 200)).body.items.map(v => v.version);
    const current = await readFile(reader, route + '/content', replacement);
    const requestedVersion = await readFile(reader, route + '/versions/1/content', original);
    const failed = {
      id: 'file-curator-recovers-after-restore-content-conflict',
      status: restore.status() === 409 && error.code === 'duplicate_content' &&
        String(error.hint).includes(retiredTwin.id) ? 'failed' : 'inconclusive',
      expected: 'After removing the live conflicting file, restore the retained earlier version as a new current version.',
      actual: { refusal, retiredTwin, retry: { status: restore.status(), code: error.code, hint: error.hint },
        history, current, requestedVersion },
    };
    await page.screenshot({path: output + '/restore-refused-after-twin-removal.png', animations: 'disabled'});
    writeFileSync(output + '/result.json', JSON.stringify(failed, null, 2) + '\n');
  }
  assert.ok(restore.ok());
  await page.getByTestId('kn-version-3').waitFor();
  await page.reload();
  await page.getByTestId('kn-tab-versions').click();
  await page.getByTestId('kn-version-3').waitFor();
  const versions = (await api('GET', route + '/versions', undefined, 200)).body.items
    .map(v => ({version: v.version, current: v.current, restored_from: v.restored_from}));
  assert.equal(versions.find(v => v.current).version, 3);
  assert.equal(versions.find(v => v.current).restored_from, 1);
  const restored = await readFile(reader, route + '/content', original);
  const displaced = await readFile(reader, route + '/versions/2/content', replacement);
  const restoredRun = await run(workflow, authority, original);
  await page.screenshot({path: output + '/restored.png', animations: 'disabled'});
  record('goal', {id: 'cockpit-file-restore-stable-workflow', status: 'passed',
    expected: 'Restore appends v3 from v1, same workflow sends original bytes, and v2 remains independently readable.',
    actual: {versions, restored, displaced, restoredRun}});
  if (conflictMode) {
    const verified = { id: 'file-curator-recovers-after-restore-content-conflict',
      status: 'passed', expected: 'Refuse leaving the current replacement unchanged while the twin exists. Restore after removing the twin.',
      actual: { refusal, retryStatus: restore.status(), versions, restored, displaced, restoredRun },
    };
    writeFileSync(output + '/result.json', JSON.stringify(verified, null, 2) + '\n');
  } else if (!documented) process.exitCode = 1;
  }
} catch (error) {
  record('harness-error', {message: redact(error.message)});
  throw error;
} finally {
  await browser?.close();
  await new Promise(resolve => receiver.close(resolve));
}
