import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {chromium} from 'playwright';
import {observeBrowserStartup} from '../lib/browser-readiness.mjs';

const runtime = process.env.QA_RUNTIME;
const base = new URL(readFileSync(join(runtime, 'origin'), 'utf8').trim());
assert.equal(base.hostname, '127.0.0.1');
const key = readFileSync(join(runtime, 'key'), 'utf8').trim();
const [label, size] = process.argv.slice(2);
assert.ok(['boundary-2000', 'fresh-a', 'fresh-b'].includes(label));
const count = Number(size);
assert.equal(count, label === 'boundary-2000' ? 2000 : 2001);

async function controls(page) {
  return page.locator('button,a,[role=button],[role=link]').evaluateAll(nodes => nodes
    .filter(node => node.getClientRects().length)
    .map(node => [node.textContent, node.getAttribute('aria-label'), node.title].filter(Boolean).join(' ').trim())
    .filter(text => /next page|previous page|load more|show more|more results|next results/i.test(text)));
}

async function observe(page) {
  let errors = 0;
  page.on('pageerror', () => errors++);
  const session = {};
  const ready = observeBrowserStartup(page, base.origin);
  await page.goto(base.href, {waitUntil:'domcontentloaded'});
  const provider = page.getByTestId('auth-provider-api-key');
  await ready(() => provider.waitFor(), session);
  await provider.click();
  const field = page.locator('input[name="api_key"]');
  await field.fill(key);
  const [login] = await Promise.all([
    page.waitForResponse(r => r.request().method() === 'POST' && r.url().split('?')[0] === base.origin + '/v1/identity/login/start'),
    field.locator('xpath=ancestor::form').locator('button[type="submit"]').click(),
  ]);
  assert.equal(login.status(), 302);
  await field.waitFor({state:'hidden'});
  await page.waitForURL(url => url.origin === base.origin && url.pathname.startsWith('/cockpit'));
  const skip = page.getByTestId('setup-skip');
  const nav = page.getByTestId('nav-settings');
  await skip.or(nav).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor();

  const responses = [];
  page.on('response', response => {
    const url = new URL(response.url());
    if (url.origin === base.origin && url.pathname === '/v1/knowledge-sources' && response.request().method() === 'GET') {
      // Chromium drops earlier bodies after a while, so each one is read as it arrives.
      const body = response.json();
      body.catch(() => {});
      responses.push({response, body});
    }
  });
  await page.goto(base.origin + '/cockpit/knowledge', {waitUntil:'domcontentloaded'});
  const sources = page.getByTestId('knowledge-sources');
  const collection = sources.locator('[data-slot="collection"]');
  const bar = collection.getByRole('searchbox');
  const summary = sources.locator('[data-testid="kn-sources-summary"]:not([aria-busy="true"])');
  await summary.waitFor();
  const before = await summary.innerText();
  const partial = sources.getByTestId('kn-list-partial');
  const warnings = [];
  if (await partial.isVisible()) {
    const message = await partial.innerText();
    assert.ok(message.includes(count.toLocaleString('en-US')));
    warnings.push(message);
  }
  const pagination = await controls(page);
  const searches = {};
  for (const suffix of ['0101','2000','2001']) {
    const name = 'BoundarySource' + suffix;
    await bar.fill(name);
    const hit = collection.getByText(name, {exact:true});
    const empty = collection.getByText('No match.', {exact:true});
    await (suffix === '2001' ? hit.or(empty) : hit).waitFor();
    assert.equal(await bar.inputValue(), name);
    const visible = await hit.isVisible();
    assert.notEqual(visible, await empty.isVisible());
    if (count === 2000 && suffix === '2001') assert.equal(visible, false);
    searches[name] = {visible, summary: await summary.innerText(), message: visible ? null : await empty.innerText()};
    if (count !== 2000 || suffix !== '2001') {
      await page.screenshot({path:join(runtime,'evidence',label+'-'+suffix+'.png')});
    }
  }
  const after = await controls(page);
  const requests = [];
  for (const {response, body} of responses) {
    assert.equal(response.status(), 200);
    const data = await body;
    assert.equal(data.total, count);
    const q = new URL(response.url()).searchParams;
    requests.push({offset:Number(q.get('offset')), limit:Number(q.get('limit')), total:data.total,
      items:data.items.length, status:response.status(), search_terms:['q','query','search'].filter(k => q.has(k))});
  }
  assert.ok(requests.length);
  assert.equal(errors, 0);
  return {profile:label, server_total:count, summary:before, requests, searches, session,
    pagination_controls:pagination, search_pagination_controls:after, partial_result_messages:warnings};
}

const browser = await chromium.launch({executablePath:process.env.QA_CHROMIUM_EXECUTABLE});
try {
  const page = await browser.newPage({locale:'en-US',viewport:{width:1440,height:900}});
  console.log(JSON.stringify(await observe(page)));
} finally {
  await browser.close();
}
