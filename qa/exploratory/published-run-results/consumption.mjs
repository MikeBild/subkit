import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
const playwright = await import(process.env.QA_PLAYWRIGHT_MODULE || 'playwright');
const chromium = playwright.chromium ?? playwright.default?.chromium;
assert.ok(chromium, 'Playwright module must export Chromium');

const { QA_BASE: base, QA_HISTORY_OUTPUT: evidence } = process.env;
const token = readFileSync('bootstrap-token', 'utf8');
assert.equal(new URL(base).hostname, '127.0.0.1');
const marker = randomUUID().slice(0, 8);
const releaseTag = JSON.parse(readFileSync(evidence + '/release.json')).tag;
assert.match(releaseTag ?? '', /^v[0-9]+(?:\.[0-9]+){1,3}(?:[-+][0-9A-Za-z.-]+)?$/);
const report = { release: releaseTag, marker, goals: [] };
let admin, browser;
const save = () => writeFileSync(evidence + '/observations.json', JSON.stringify(report, null, 2) + '\n');

async function api(path, expected, { key = admin, body } = {}) {
  const response = await fetch(base + path, { method: body ? 'POST' : 'GET', redirect: 'error',
    headers: { ...(key && { authorization: 'Bearer ' + key }), ...(body && { 'content-type': 'application/json' }) },
    body: body && JSON.stringify(body), signal: AbortSignal.timeout(20000) });
  const result = await response.json();
  appendFileSync(evidence + '/http.jsonl', JSON.stringify({at: new Date().toISOString(), method: body ? 'POST' : 'GET',
    path: path.replaceAll(/[a-f0-9-]{36}/g, ':id'), status: response.status, code: result.code}) + '\n');
  assert.equal(response.status, expected, path + ' ' + (result.code ?? ''));
  return result;
}
async function keyFor(id, name) {
  return (await api('/v1/identity/api-keys', 201, { body: {
    owner_kind: 'user', owner_id: id, name, expires_at: new Date(Date.now() + 1800000).toISOString(),
  }})).plaintext_key;
}
async function signIn(key) {
  const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1280, height: 960 } });
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]').filter({ visible: true }).first();
  await field.fill(key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const skip = page.getByTestId('setup-skip');
  if (await skip.waitFor({ timeout: 2500 }).then(() => true, () => false)) await skip.click();
  return page;
}

const heading = 'Morning dispatch summary';
const selected = '# ' + heading + '\n\n**Ready for review.**\n';
const fallback = '# Legacy dispatch summary\n\n**Ready for review.**\n';
const sensitiveText = '# Synthetic confidential dispatch\n\nDummy routing note only.\n';
const longHeading = 'Clôture · 東京 · Zürich';
const start = '# ' + longHeading + '\n\n';
const line = '東京・Zürich・São Paulo・clôture · 🌿. ';
const end = '\n\nEnd of reconciliation.';
const notice = 'Shortened: the result is longer than 64 KB.';
const digest = text => createHash('sha256').update(text).digest('hex');
function utf8Prefix(text, limit) {
  let size = 0, prefix = '';
  for (const char of text) {
    size += Buffer.byteLength(char);
    if (size > limit) break;
    prefix += char;
  }
  return prefix;
}

let authorKey, readerKey, author;
async function run(label, {source, transform, schema, privacy, expectedHeading, saveLong = false}) {
  const receipt = {label};
  report.runs.push(receipt);
  const { workflow_id: wid, version_id: version } = await api('/v1/workflows/drafts', 201, { key: authorKey, body: {
    definition: { name: label, slug: 'qa-report-' + label.toLowerCase().replaceAll(' ', '-'),
      ...(schema && {output_schema: schema}), ...(privacy && {execution_privacy: privacy}),
      steps: [{id: 'prepare', kind: 'transform', language: 'javascript', expression: source}],
      output_transform: transform },
  }});
  const path = '/v1/workflows/' + wid;
  const preview = await api(path + '/versions/' + version + '/authority-preview?environment=dev', 200, {key: authorKey});
  receipt.approval = await author.evaluate(async ({path, version, digest}) => {
    const session = await (await fetch('/v1/cockpit/bootstrap')).json();
    const response = await fetch(path + '/activate-draft', {method: 'POST',
      headers: {'content-type': 'application/json', 'x-subkit-csrf': session.csrf_token},
      body: JSON.stringify({workflow_version_id: version, expected_current_version_id: null,
        expected_manifest_digest: digest, execution_environment: 'dev'})});
    return {status: response.status, code: (await response.json()).code};
  }, {path, version, digest: preview.digest});
  assert.equal(receipt.approval.status, 200);
  assert.equal((await api(path, 200, {key: authorKey})).current_version_id, version);
  const exec = await api('/v1/executions', 200, {key: authorKey, body: {
    source: 'saved', workflow_id: wid, input: {}, idempotency_key: marker + wid,
  }});
  const endpoint = '/v1/executions/' + exec.execution_id;
  let row;
  for (let k = 0; k < 40; k++) {
    row = await api(endpoint, 200, {key: readerKey});
    if (!['queued','pending','running'].includes(row.status)) break;
    await delay(250);
  }
  assert.equal(row.status, 'succeeded');
  assert.equal(row.workflow_version_id, version);
  const text = row.result_markdown;
  Object.assign(receipt, {workflowId: wid, version, executionId: exec.execution_id, status: row.status,
    privacy: privacy ?? 'default', truncated: row.result_markdown_truncated,
    bytes: typeof text === 'string' ? Buffer.byteLength(text) : null,
    sha256: typeof text === 'string' ? digest(text) : null});
  if (!saveLong) receipt.reportMarkdown = text;
  else if (typeof text === 'string') writeFileSync(evidence+'/' + label.replaceAll(' ','-') + '.md', text);
  const reader = await signIn(readerKey);
  try {
    await reader.goto(base + '/cockpit/runs/' + exec.execution_id);
    const result = reader.getByTestId('run-detail-result');
    await result.waitFor();
    await reader.reload();
    await result.waitFor();
    const visible = await result.innerText();
    receipt.reportHeadingVisible = expectedHeading ? visible.includes(expectedHeading) : null;
    const indicator = reader.getByTestId('run-detail-result-truncated');
    receipt.notice = await indicator.count() ? await indicator.innerText() : null;
    receipt.noReportState = visible.includes('This run left no result.');
    receipt.syntheticConfidentialMarkerVisible = visible.includes('Synthetic confidential dispatch');
    const reread = await api(endpoint, 200, {key: readerKey});
    receipt.persistedAfterReload = reread.result_markdown === text &&
      reread.result_markdown_truncated === row.result_markdown_truncated &&
      reread.workflow_version_id === version;
    await result.scrollIntoViewIfNeeded();
    await reader.screenshot({path: evidence+'/' + label.replaceAll(' ','-') + '.png', animations: 'disabled'});
    if (saveLong) {
      const bottom = receipt.notice ? indicator : result;
      await bottom.evaluate(el => el.scrollIntoView({block:'end'}));
      await reader.screenshot({path: evidence+'/' + label.replaceAll(' ','-') + '-end.png', animations:'disabled'});
    }
    return {text, receipt};
  } finally {
    await reader.context().close();
    save();
  }
}

function goal(id, expected, actual, status) {
  report.goals.push({id,expected,actual,status});
  if (status !== 'passed') process.exitCode=1;
  save();
}
async function evaluate(id, work) {
  try { await work(); }
  catch (error) { goal(id, 'Complete the signed release workflow and independent readbacks.', {error:error.message.split('\n')[0]}, 'inconclusive'); }
}

try {
  report.runs = [];
  const boot = await api('/v1/bootstrap/complete', 200, {key: null, body: {token,
    admin_email:'report-author@example.test', tenant_name:'Synthetic dispatch reports',
    llm_provider:'mock', llm_api_key:'mock'}});
  admin = boot.api_key;
  const user = await api('/v1/identity/users', 201, {body:{
    email:'report-reader@example.test', display_name:'Dispatch reader', role:'member', invite:{}}});
  await api('/v1/identity/invites/redeem',200,{key:null,body:{token:user.invite.plaintext_token}});
  authorKey = await keyFor(boot.user_id,'Dispatch report author');
  readerKey = await keyFor(user.id,'Independent dispatch reader');
  browser = await chromium.launch({executablePath:'/usr/bin/chromium'});
  author = await signIn(authorKey);
  const source = 'return ' + JSON.stringify({note:selected, result_markdown:fallback}) + ';';
  const transform = '{"summary": $scope.prepare.data.note, "result_markdown": $scope.prepare.data.result_markdown}';
  await evaluate('report-reader-declared-versus-fallback', async () => {
    const marked = await run('Declared summary',{source,transform,expectedHeading:heading,
      schema:{type:'object',properties:{summary:{type:'string',contentMediaType:'text/markdown'}}}});
    const byName = await run('Legacy summary',{source,transform,expectedHeading:'Legacy dispatch summary'});
    const pass = marked.text === selected && byName.text === fallback && [marked,byName].every(({receipt}) =>
      receipt.persistedAfterReload && receipt.reportHeadingVisible && receipt.truncated === false && !receipt.notice);
    goal('report-reader-declared-versus-fallback','A shift reader receives the declared transformed summary when both fields exist, and the named fallback when there is no declaration.',
      {declared:marked.receipt, fallback:byName.receipt}, pass?'passed':'failed');
  });
  await evaluate('report-reader-localized-boundary-regression', async () => {
    const observations = [];
    for (const [label,repeats] of [['Localized closeout byte threshold',1550],['Localized closeout unit threshold',2200]]) {
      const full = start + line.repeat(repeats) + end;
      const oracle = utf8Prefix(full, 65536);
      const long = await run(label,{expectedHeading:longHeading,saveLong:true,
        source:'return { result_markdown: '+JSON.stringify(start)+' + '+JSON.stringify(line)+'.repeat('+repeats+') + '+JSON.stringify(end)+' };',
        transform:'$scope.prepare.data'});
      observations.push({inputBytes:Buffer.byteLength(full), inputCodeUnits:full.length,
        oracleBytes:Buffer.byteLength(oracle), exactUtf8Prefix:long.text===oracle,
        exactUtf16Slice:long.text===full.slice(0,65536), returnedFullInput:long.text===full, ...long.receipt});
    }
    const pass = observations.every(actual => actual.exactUtf8Prefix && actual.truncated && actual.notice===notice &&
      actual.reportHeadingVisible && actual.persistedAfterReload);
    goal('report-reader-localized-boundary-regression','An oversized localized result keeps at most 65536 UTF-8 bytes, preserves the character boundary and displays the exact truncation notice.',
      observations,pass?'passed':'failed');
  });
  await evaluate('report-reader-confidential-success-suppressed', async () => {
    const options = {source:'return '+JSON.stringify({result_markdown:sensitiveText})+';',
      transform:'$scope.prepare.data'};
    const control = await run('Standard retention',{...options,expectedHeading:'Synthetic confidential dispatch'});
    assert.equal(control.text,sensitiveText,'Standard workflow must prove the fixture can publish a report');
    const confidential = await run('Confidential retention',{...options,privacy:'sensitive'});
    const pass = confidential.text===null && confidential.receipt.truncated===false &&
      confidential.receipt.noReportState && !confidential.receipt.syntheticConfidentialMarkerVisible &&
      [control,confidential].every(({receipt})=>receipt.persistedAfterReload);
    goal('report-reader-confidential-success-suppressed','An otherwise report-producing confidential workflow succeeds without retaining a Markdown report.',
      {control:control.receipt, confidential:confidential.receipt},pass?'passed':'failed');
  });
} catch (error) {
  report.blocker = error.message.split('\n')[0];
  process.exitCode = 1;
} finally {
  await browser?.close();
  save();
}
