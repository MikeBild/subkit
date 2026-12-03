import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { PIN } from '../../release-pin.mjs';

const base = process.env.QA_BASE;
const key = process.env.SUBKIT_API_KEY;
const evidence = process.env.QA_RUNTIME + '/evidence';
const report = { schema_version: 1, release: PIN.version, steps: [] };
let stage = 'sign-in';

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
    throw error;
  }
  return result.data;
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


const title = 'Juniper Reimbursement Policy';
const before = '# Juniper Reimbursement Policy\n\nMileage reimbursement ceiling is 45 units per day. Legacy marker ambercap.';
const after = '# Juniper Reimbursement Policy\n\nMileage reimbursement ceiling is 65 units per day. Approved marker silvercap.';
const searchPath = term => '/v1/knowledge-sources/search?q=' + encodeURIComponent(term);

async function exercise(browser) {
  const author = await signIn(browser);
  const created = await http('/v1/knowledge-sources/inline', { method: 'POST', status: 201,
    body: { name: title, content: before } });
  const path = '/v1/knowledge-sources/' + created.id;
  report.source_id = created.id;

  async function hits(term, session) {
    return (await http(searchPath(term), session)).hits
      .filter(hit => hit.knowledge_source_id === created.id)
      .map(({ id, knowledge_source_id, source_name, path, title, snippet }) =>
        ({ id, knowledge_source_id, source_name, path, title, snippet }));
  }
  async function current(session, term, absent, expected) {
    const content = await http(path + '/content', session);
    const source = await http(path, session);
    const matches = await hits(term, session);
    const obsolete = await hits(absent, session);
    const discovery = await hits('ceiling', session);
    report.steps.push({ step: stage, expected: { content: expected, obsolete_hits: 0 },
      actual: { content: content.documents[0].content, version: content.version, status: source.status, matches,
        obsolete_hits: obsolete, discovery } });
    assert.equal(source.status, 'active');
    assert.equal(content.documents[0].content, expected);
    assert.ok(matches.length > 0 && discovery.length > 0);
    assert.equal(obsolete.length, 0);
    assert.ok(discovery.some(hit => hit.source_name === title && hit.snippet.includes(expected === before ? '45' : '65')));
    return content;
  }

  stage = 'published-before';
  const first = await current(author, 'ambercap', 'silvercap', before);
  stage = 'publish-correction';
  const updated = await http(path + '/content', { ...author, method: 'PUT', body: {
    expected_version: first.version, path: first.documents[0].path, content: after,
  } });
  assert.ok(updated.version !== first.version);
  await author.page.context().close();

  stage = 'corrected-citation-fresh-session';
  const reader = await signIn(browser);
  const corrected = await current(reader, 'silvercap', 'ambercap', after);
  const initialCitation = report.steps.find(step => step.step === 'published-before').actual.discovery[0];
  const correctedCitation = report.steps.at(-1).actual.discovery[0];
  assert.equal(correctedCitation.knowledge_source_id, initialCitation.knowledge_source_id);
  assert.notEqual(correctedCitation.snippet, initialCitation.snippet);
  report.steps.push({ step: 'citation-comparison', expected: 'Same source with updated cited text',
    actual: { before: initialCitation, after: correctedCitation } });
  const { items: versions } = await http(path + '/history', reader);
  const original = await http(path + '/history/1', reader);
  assert.equal(original.documents[0].content, before);
  assert.deepEqual(versions.map(row => row.current), [true, false]);
  report.steps.push({ step: 'historic-source', expected: { original: before, current_flags: [true, false] },
    actual: { original: original.documents[0].content, current_flags: versions.map(row => row.current) } });

  stage = 'cancel-restore-in-cockpit';
  const page = reader.page;
  const url = base + '/cockpit/knowledge/' + created.id;
  await page.goto(url);
  const tab = page.getByRole('tab', { name: 'Versions', exact: true });
  const skip = page.getByTestId('setup-skip');
  await tab.or(skip).first().waitFor();
  if (await skip.isVisible()) {
    await skip.click();
    await skip.waitFor({ state: 'hidden' });
    await page.goto(url);
  }
  await tab.click();
  await page.getByTestId('kn-version-1').click();
  await page.getByTestId('kn-version-restore').click();
  const dialog = page.getByTestId('kn-restore-confirm');
  await dialog.waitFor();
  await page.screenshot({ path: evidence + '/restore-confirmation.png', mask: [page.locator('input,textarea')] });
  await dialog.getByRole('button', { name: 'Cancel', exact: true }).click();
  await dialog.waitFor({ state: 'hidden' });
  assert.deepEqual((await http(path + '/history', reader)).items, versions);
  const afterCancel = await current(reader, 'silvercap', 'ambercap', after);
  assert.equal(afterCancel.version, corrected.version);

  stage = 'retire-with-history';
  await http(path, { ...reader, method: 'PATCH', body: { status: 'inactive' } });
  await reader.page.context().close();
  const final = await signIn(browser);
  const retired = await http(path, final);
  const retiredHits = await hits('Juniper', final);
  const retained = await http(path + '/history/1', final);
  const retainedCurrent = await http(path + '/content', final);
  report.steps.push({ step: stage, expected: { status: 'inactive', hits: [], original: before, corrected: after },
    actual: { status: retired.status, hits: retiredHits, original: retained.documents[0].content,
      corrected: retainedCurrent.documents[0].content } });
  assert.equal(retired.status, 'inactive');
  assert.deepEqual(retiredHits, []);
  assert.equal(retained.documents[0].content, before);
  assert.equal(retainedCurrent.documents[0].content, after);
}

try {
  const browser = await chromium.launch();
  try {
    await exercise(browser);
  } finally {
    await browser.close();
  }
  report.status = 'passed';
} catch (error) {
  report.status = 'failed';
  report.diagnostic = { stage, kind: error.name, ...error.proof,
    source: error.stack?.match(/journey\.mjs:\d+:\d+/)?.[0] };
} finally {
  writeFileSync(evidence + '/result.json', JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ status: report.status, diagnostic: report.diagnostic }));
}
process.exitCode = report.status === 'passed' ? 0 : 1;
