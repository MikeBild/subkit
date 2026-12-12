import { isolatedCase, runIsolated } from './isolated.mjs';
import { observeBrowserStartup } from '../../lib/browser-readiness.mjs';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import {createRequire} from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const env = process.env, base = env.QA_BASE, out = env.QA_RESULTS;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), http: [], attempts: [], surface: 'Cockpit Chromium plus independent HTTP reads' };
let browser, cookie, csrf, prefix;
let selectedCases;
const branding = '/v1/tenant/branding';
async function api(path, method = 'GET', body, options = {}) {
  const response = await fetch(base + path, {
    method, signal: AbortSignal.timeout(15000),
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...(options.session ? { cookie, origin: base, 'x-subkit-csrf': csrf ?? '' } :
        options.key ? { authorization: 'Bearer ' + options.key } : {}),
      ...options.headers },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const data = await response.json().catch(() => null);
  report.http.push({ at: now(), path, method, status: response.status, code: data?.code ?? null });
  return { status: response.status, data, response };
}
async function ok(path, method, body, options, status = 200) {
  const result = await api(path, method, body, options);
  assert.equal(result.status, status, method + ' ' + path + ' ' + (result.data?.code ?? ''));
  return result.data;
}
async function browserResponse(response) {
  report.http.push({ at: now(), path: new URL(response.url()).pathname,
    method: response.request().method(), status: response.status() });
}
async function ready(page) {
  const skip = page.getByTestId('setup-skip');
  const nav = page.getByTestId('nav-settings');
  await skip.or(nav).first().waitFor({timeout: 10000});
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor();
}
async function goal(id, contract, expected, check) {
  if (selectedCases && !selectedCases.has(id)) return;
  const row = {id, contract, expected, status: 'inconclusive'};
  report.attempts.push(row);
  try { await check(row); row.status = 'passed'; }
  catch (error) { row.error = String(error.message); row.status = error.name === 'AssertionError' ? 'failed' : 'inconclusive'; }
}
if (JSON.parse(readFileSync(out + '/reservation.json', 'utf8')).selectedCases?.includes(isolatedCase)) {
  await runIsolated(env);
} else try {
  const local = await api('/v1/identity/local-session','POST',{
    device_id:'02ad9a28-b97c-49f2-a54f-8aae4ebd9fed', device_label:'Synthetic knowledge audit', owner:{name:'Fixture owner'},
  },{headers:{'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim()}});
  assert.equal(local.status,200);
  prefix='/cockpit/i/'+local.data.installation_id;
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  const session={session:true};
  csrf=(await ok(prefix+'/api/v1/cockpit/bootstrap','GET',undefined,session)).csrf_token;
  browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
  const c=await browser.newContext({locale:'en-US',viewport:{width:1440,height:1150}});
  const [name,...value]=cookie.split('=');
  await c.addCookies([{name,value:value.join('='),url:base}]);
  const page=await c.newPage();
  const startup = observeBrowserStartup(page,new URL(base).origin);
  report.initialDocument = {};
  await page.goto(base+prefix+'/');
  await startup(ready,report.initialDocument);
  page.setDefaultTimeout(10000);
  const actor=await ok(prefix+'/api/v1/identity/whoami','GET',undefined,session);
  const keyFor=async id=>(await ok(prefix+'/api/v1/identity/api-keys','POST',
    {owner_kind:'user',owner_id:id,name:'Synthetic knowledge QA'},session,201)).plaintext_key;
  const author=await keyFor(actor.id);
  const member=await ok(prefix+'/api/v1/identity/users','POST',{email:'knowledge-cockpit-reader@example.test',display_name:'Synthetic reader',role:'member',invite:{}},session,201);
  await ok('/v1/identity/invites/redeem','POST',{token:member.invite.plaintext_token});
  const reader=await keyFor(member.id);
  const route='/v1/knowledge-sources',owner={key:author},peer={key:reader};
  const doc='apps/engine/src/http/reference/maintain-sources-skills-and-files.en.md';
  const ui='apps/cockpit/src/features/knowledge/ui/';
  const id=x=>page.getByTestId(x);
  const detail=id=>ok(route+'/'+id,'GET',undefined,peer);
  const data=id=>ok(route+'/'+id+'/content','GET',undefined,peer);
  const inventory=async()=> (await ok(route,'GET',undefined,peer)).items;
  const seed=(slug,name,content)=>ok(route+'/inline','POST',{slug,name,content},owner,201);
  const shot=name=>page.screenshot({path:out+'/'+name+'.png'});
  const heading=name=>page.getByRole('heading',{name,exact:true}).first();
  const shell=slug=>base+prefix+slug;
  const open=async source=>{await page.goto(shell('/knowledge/'+source.id));await heading(source.name).waitFor();};
  const add=async()=>{
    await page.goto(shell('/knowledge'));
    await id('kn-sources-add').click();
    await id('kn-sources-mode-text').click();
  };
  const review=async()=>{
    await page.getByRole('button',{name:'More actions',exact:true}).click();
    await id('kn-sources-review').click();
    await id('kn-sources-review-dialog').waitFor();
  };
  const monitor=res=>{
    const pathname=new URL(res.url()).pathname;
    if(pathname.includes('/api/v1/knowledge-sources')||pathname.endsWith('/api/v1/attention'))void browserResponse(res);
  };
  page.on('response',monitor);
  const original='## Raw formatting\n\nSynthetic *italic* and **bold** for 東京 and Zürich.';
  const raw=await seed('raw-source-fixture','Raw source fixture',original);
  const cancelled=await seed('review-cancel-fixture','Review cancellation fixture','A separate review control.');
  const due=await seed('review-overview-fixture','Overview due source','A synthetic document for review.');
  const bundle=(await ok(route+'/bundle','POST',{name:'Navigation bundle fixture',slug:'navigation-bundle-fixture',files:[
    {path:'/north.md',content:'# North depot\n\nInspect the north warehouse doors.'},
    {path:'/south.md',content:'# South depot\n\nInspect the south delivery lamps.'},
  ]},owner,200)).knowledge_source;
  const mainDoc='apps/cockpit/src/features/knowledge/ui/sources-list.tsx';
  const shellDoc='apps/cockpit/src/features/knowledge/shell.tsx';
  const collection=page.locator('[data-slot="collection"]');
  const titles=scope=>scope.locator('li button span[title]');
  const names=scope=>titles(scope ?? collection).allInnerTexts();
  const rowOf=name=>collection.getByRole('button',{name,exact:true});
  const search=collection.getByRole('searchbox');
  const index=async()=>{await page.goto(shell('/knowledge'));await rowOf(raw.name).waitFor();};
  const checkLocation=(row)=>{
    const actual=new URL(page.url()).pathname;
    const expected=prefix+'/knowledge';
    row.location={actual,expected};
    assert.equal(actual,expected,'The source collection URL must retain the current installation');
  };
  const { goals, doc_proof, selectedCases: requested } = JSON.parse(readFileSync(out + '/reservation.json', 'utf8'));
  if (requested !== undefined) {
    assert.ok(Array.isArray(requested) && requested.length > 0);
    selectedCases = new Set(requested);
    for (const id of selectedCases) assert.ok(Object.hasOwn(goals, id), 'Unreserved case: ' + id);
  }
  const check=(tail,fn)=>{const i='cockpit-source-view-'+tail;return goal(i,doc_proof[i],goals[i],fn);};
  const readNames=async()=>(await inventory()).map(x=>x.name).sort();
  const sections=collection.locator('section[aria-label]');
  const groups=()=>sections.evaluateAll(items=>items.map(item=>item.getAttribute('aria-label')));
  const group=value=>collection.locator('[data-segment="'+value+'"]').click();
  await check('kind-groups-retain-exact-source-membership',async row=>{
    await index();await group('kind');
    await page.waitForURL(u=>u.searchParams.get('group')==='kind');
    const expected=await readNames();
    const grouped={};
    for (const section of await sections.all()) {
      grouped[await section.getAttribute('aria-label')]=await names(section);
    }
    row.actual={groups:await groups(),grouped,shown:(await names()).sort(),expected};
    await shot('group-by-source-kind');
    assert.equal(row.actual.groups.length,2);
    assert.deepEqual(grouped.Collection,[bundle.name]);
    assert.deepEqual(grouped.Text.sort(),expected.filter(name=>name!==bundle.name));
    assert.deepEqual(row.actual.shown,expected);
  });
  await check('status-labels-preserve-inventory', async row => {
    const expected = await readNames();
    const statusOf = async source => (await inventory()).find(item => item.id === source.id)?.status;
    const labelOf = (source, label) => collection.getByRole('listitem')
      .filter({ has: page.getByRole('button', { name: source.name, exact: true }) })
      .getByText(label, { exact: true });
    assert.equal(await statusOf(bundle), 'active');
    assert.equal(await statusOf(raw), 'active');
    try {
      await ok(route + '/' + bundle.id, 'PATCH', { status: 'inactive' }, owner);
      await index();
      row.actual = {
        stored: await statusOf(bundle),
        offVisible: await labelOf(bundle, 'Off').isVisible(),
        controlActive: await labelOf(raw, 'Active').isVisible(),
        shown: (await names()).sort(),
      };
      assert.deepEqual(row.actual, { stored: 'inactive', offVisible: true, controlActive: true, shown: expected });
      await shot('source-off-and-active-status');
    } finally {
      await ok(route + '/' + bundle.id, 'PATCH', { status: 'active' }, owner);
    }
    await index();
    row.actual.restored = {
      stored: await statusOf(bundle),
      activeVisible: await labelOf(bundle, 'Active').isVisible(), controlActive: await labelOf(raw, 'Active').isVisible(),
      shown: (await names()).sort(),
    };
    assert.deepEqual(row.actual.restored, { stored: 'active', activeVisible: true, controlActive: true, shown: expected });
  });
  await check('category-and-query-intersection',async row=>{
    await ok(route+'/'+raw.id,'PATCH',{category:'local-catalog'},owner);
    await ok(route+'/'+due.id,'PATCH',{category:'local-catalog'},owner);
    await index();
    await collection.getByRole('button',{name:/^Local Catalog\b/}).click();
    await search.fill('fixture');
    await page.waitForURL(u=>u.searchParams.get('q')==='fixture');
    checkLocation(row);
    const http=await inventory();
    const expected=http.filter(x=>x.category==='local-catalog'&&x.name.toLowerCase().includes('fixture')).map(x=>x.name).sort();
    row.actual={shown:(await names()).sort(),expected,categoryOnly:http.filter(x=>x.category==='local-catalog').length,
      queryOnly:http.filter(x=>x.name.toLowerCase().includes('fixture')).length};
    await shot('category-and-query-intersection');
    assert.deepEqual(row.actual.shown,expected);
    assert.ok(row.actual.categoryOnly>expected.length&&row.actual.queryOnly>expected.length);
  });
  await check('query-link-opens-filtered-inventory-after-reload',async row=>{
    await index();
    await search.fill('Raw source');
    await page.waitForURL(u=>u.searchParams.get('q')==='Raw source');
    checkLocation(row);
    const copiedUrl = page.url();
    await page.reload();await rowOf(raw.name).waitFor();
    row.actual={query:await search.inputValue(),shown:await names(),independent:(await detail(raw.id)).name};
    await shot('source-query-after-reload');
    assert.deepEqual(row.actual,{query:'Raw source',shown:[raw.name],independent:raw.name});
    const fresh = await browser.newContext({ locale: 'en-US' });
    try {
      await fresh.addCookies(await c.cookies(base));
      const identity = await fresh.request.get(shell('/api/v1/identity/whoami'));
      assert.equal(identity.status(), 200);
      assert.equal((await identity.json()).id, actor.id);
      const reopened = await fresh.newPage();
      const startup = observeBrowserStartup(reopened, new URL(base).origin);
      const list = reopened.locator('[data-slot="collection"]');
      const observation = { documents: [] };
      row.actual.fresh = observation;
      reopened.on('response', response => {
        if (response.request().isNavigationRequest() && response.frame() === reopened.mainFrame()) {
          observation.documents.push({status: response.status(), sameUrl: response.url() === copiedUrl});
        }
      });
      const transfer = await fresh.newCDPSession(reopened);
      const documents = new Map();
      const requests = new Map();
      const imageLoads = new Map();
      observation.network = [];
      await transfer.send('Network.enable');
      transfer.on('Network.requestWillBeSent', event => {
        if (event.type === 'Document' && event.request.url === copiedUrl) {
          const document = { started: event.timestamp, requests: 0, responses429: 0, encodedBytes: 0, finished: 0 };
          documents.set(event.loaderId, document);
          observation.network.push(document);
        }
        const document = documents.get(event.loaderId);
        if (!document || !event.request.url.startsWith(base + '/')) return;
        document.requests++;
        requests.set(event.requestId, document);
      });
      transfer.on('Network.responseReceived', event => {
        const document = requests.get(event.requestId);
        if (document && new URL(event.response.url).pathname.endsWith('.svg')) {
          const image = {
            kind: new URL(event.response.url).pathname.endsWith('/favicon.svg') ? 'favicon' : 'svg',
            status: event.response.status,
            finished: false,
          };
          (document.svgLoads ??= []).push(image);
          imageLoads.set(event.requestId, image);
        }
        if (document && event.response.status === 429) {
          document.responses429++;
          const match = new URL(event.response.url).pathname.match(/\.(woff2?|ttf|css|js|png|svg|json)$/i);
          const kind = event.type + ':' + (match ? match[1].toLowerCase() : 'other');
          const counts = document.throttledTypes ??= {};
          counts[kind] = (counts[kind] ?? 0) + 1;
        }
      });
      transfer.on('Network.loadingFinished', event => {
        const document = requests.get(event.requestId);
        if (!document) return;
        const image = imageLoads.get(event.requestId);
        if (image) image.finished = true;
        document.encodedBytes += event.encodedDataLength;
        document.finished++;
      });
      await transfer.send('DOM.enable');
      await transfer.send('CSS.enable');
      const fontReadback = async () => {
        const state = await reopened.evaluate(() => ({
          status: document.fonts.status,
          faces: Array.from(document.fonts, face => ({ family: face.family, status: face.status })),
        }));
        await transfer.send('DOM.getDocument');
        const { result } = await transfer.send('Runtime.evaluate', {
          expression: `Array.from(document.querySelectorAll('button *, [role="button"] *, button, [role="button"]')).find(el => !el.childElementCount && el.getClientRects().length && el.textContent.trim() === ${JSON.stringify(raw.name)})`,
        });
        if (result.objectId) {
          try {
            const { nodeId } = await transfer.send('DOM.requestNode', { objectId: result.objectId });
            state.rowFonts = (await transfer.send('CSS.getPlatformFontsForNode', { nodeId })).fonts;
          } finally {
            await transfer.send('Runtime.releaseObject', { objectId: result.objectId });
          }
        }
        return state;
      };
      const response = await reopened.goto(copiedUrl);
      observation.documentStatus = response?.status();
      observation.sameUrl = reopened.url() === copiedUrl;
      let attempt = 0;
      await startup(async () => {
        const image = attempt++ === 0 ? 'fresh-query-first-view.jpg' : 'fresh-query-after-reload.jpg';
        try {
          await list.getByRole('button', { name: raw.name, exact: true }).waitFor();
          const navigation = await reopened.evaluate(() => performance.now());
          observation.network.at(-1).visibleAfterMs = Math.round(navigation);
          if (attempt === 1) {
            try {
              const { data } = await transfer.send('Page.captureScreenshot', { format: 'jpeg', quality: 70 });
              writeFileSync(out + '/fresh-query-visible.jpg', Buffer.from(data, 'base64'));
              observation.visibleFonts = await fontReadback();
            } catch (error) {
              observation.fontObservationError = error.name;
            }
          }
        } finally {
          await reopened.screenshot({path: out + '/' + image, type: 'jpeg', quality: 70});
        }
      }, observation);
      observation.query = await list.getByRole('searchbox').inputValue();
      observation.shown = await names(list);
      assert.equal(observation.documentStatus, 200);
      assert.equal(observation.sameUrl, true);
      assert.equal(reopened.url(), copiedUrl);
      assert.equal(observation.query, 'Raw source');
      assert.deepEqual(observation.shown, [raw.name]);
      try {
        await reopened.evaluate(() => document.fonts.ready.then(() => undefined));
        observation.settledFonts = await fontReadback();
        await reopened.screenshot({path: out + '/fresh-query-fonts-settled.jpg', type: 'jpeg', quality: 70});
      } catch (error) {
        observation.fontObservationError = error.name;
      }
      if (observation.startup?.recoveredAfterReload) {
        throw new Error('The copied query became visible only after a reload in the fresh context');
      }
    } finally {
      await fresh.close();
    }
  });
  await check('group-link-retains-mode-after-reload',async row=>{
    await index();await group('category');
    await page.waitForURL(u=>u.searchParams.get('group')==='category');
    const before=await groups(), expected=await readNames();
    checkLocation(row);
    await page.reload();await rowOf(raw.name).waitFor();
    row.actual={mode:new URL(page.url()).searchParams.get('group'),before,after:await groups(),shown:(await names()).sort()};
    await shot('source-group-after-reload');
    assert.ok(before.length>1);assert.deepEqual(row.actual,{mode:'category',before,after:before,shown:expected});
  });
  await check('group-reset-restores-ungrouped-inventory',async row=>{
    await index();await group('kind');
    await page.waitForURL(u=>u.searchParams.get('group')==='kind');
    const before=await groups(), expected=await readNames();
    await group('none');
    await page.waitForURL(u=>!u.searchParams.has('group')||u.searchParams.get('group')==='none');
    checkLocation(row);
    row.actual={before,after:await groups(),shown:(await names()).sort()};
    await shot('source-group-reset');
    assert.equal(before.length,2);assert.deepEqual(row.actual,{before,after:[],shown:expected});
  });
} catch(error) {report.setup_error=String(error.message).slice(0,1000);}
finally {
  if(browser) await browser.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':report.attempts.length===(selectedCases?.size ?? 6)&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
