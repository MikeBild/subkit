import { createHash, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import {createRequire} from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const env = process.env, base = env.QA_BASE, out = env.QA_RESULTS;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), http: [], attempts: [], surface: 'Cockpit Chromium plus independent HTTP reads' };
let browser, cookie, csrf, prefix;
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
  report.http.push({ at: now(), path: new URL(path, base).pathname, method, status: response.status, code: data?.code ?? null });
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
  const row = {id, contract, expected, status: 'inconclusive'};
  report.attempts.push(row);
  try { await check(row); row.status = 'passed'; }
  catch (error) { row.error = String(error.message); row.status = error.name === 'AssertionError' ? 'failed' : 'inconclusive'; }
}
try {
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
  await page.goto(base+prefix+'/');
  await ready(page);
  page.setDefaultTimeout(10000);
  const actor=await ok(prefix+'/api/v1/identity/whoami','GET',undefined,session);
  const keyFor=async id=>(await ok(prefix+'/api/v1/identity/api-keys','POST',
    {owner_kind:'user',owner_id:id,name:'Synthetic knowledge QA'},session,201)).plaintext_key;
  const author=await keyFor(actor.id);
  const member=await ok(prefix+'/api/v1/identity/users','POST',{email:'knowledge-cockpit-reader@example.test',display_name:'Synthetic reader',role:'member',invite:{}},session,201);
  await ok('/v1/identity/invites/redeem','POST',{token:member.invite.plaintext_token});
  const reader=await keyFor(member.id);
  const route='/v1/intake/items',owner={key:author},peer={key:reader};
  const id=x=>page.getByTestId(x);
  const shot=n=>page.screenshot({path:out+'/'+n+'.png'});
  const doc='apps/cockpit/src/features/knowledge/inbox.tsx';
  const seed=(title,body,source_url)=>ok(route,'POST',{title,body,captured_at:now(),client_request_id:randomUUID(),
    category:'station-notes',...(source_url?{source_url}:{})},owner,201);
  const original='https://station.example.test/reference?q=Z%C3%BCrich#platform';
  const a=await seed('Depot note A','Local marker Zürich stored in this note only.');
  const b=await seed('Station article B','Browser record for the station.',original);
  const clipReview=await seed('Station reviewing C','Browser record waiting for review.','https://review.example.test/other');
  await ok(route+'/'+clipReview.id,'PATCH',{expected_version:clipReview.version,state:'reviewing'},owner);
  const saved=x=>ok(route+'/'+x.id,'GET',undefined,peer);
  page.on('response',res=>{if(new URL(res.url()).pathname.startsWith(prefix+'/api/v1/intake'))void browserResponse(res);});
  const visible=name=>page.getByText(name,{exact:true});
  const inbox=id('inbox-page');
  const selectEntry=name=>inbox.getByRole('checkbox',{name:'Select '+name,exact:true});
  const titles=async()=>(await inbox.getByRole('listitem').locator('button span[title]').allInnerTexts()).sort();
  const home=async()=>{await page.goto(base+prefix+'/intake');await visible(a.title).waitFor();await visible(b.title).waitFor();await visible(clipReview.title).waitFor();};
  const select=async (name,value)=>{await id(name).click();await id(name+'-option-'+value).click();};
  await goal('cockpit-inbox-filter-sheet-dismissal-does-not-apply',doc+':215-237,412-437; packages/ui/src/organisms/filter-bar.tsx:87-110','Closing the filter sheet without applying keeps the current Inbox rows',async r=>{
    await home();const before=await titles();
    await id('filter-bar-open').click();await select('kn-inbox-origin','note');await id('filter-bar-sheet').getByRole('button',{name:'Close',exact:true}).click();
    await id('filter-bar-sheet').waitFor({state:'hidden'});
    r.actual={before,after:await titles(),http:(await saved(b)).original_snapshot.origin};await shot('dismissed-filter');
    assert.deepEqual(r.actual.after,before);
    assert.equal(before.length,3);
    assert.equal(r.actual.http,'capture');
  });
  await goal('cockpit-inbox-filters-intersect-origin-and-review-state',doc+':214-237,412-437','The collected browser filter excludes the collected note and the browser item under review',async r=>{
    await home();await id('filter-bar-open').click();
    await select('kn-inbox-origin','clip');await select('kn-inbox-state','collected');
    await id('filter-bar-apply').click();await visible(a.title).waitFor({state:'hidden'});await visible(clipReview.title).waitFor({state:'hidden'});
    const oracle=await ok(route+'?origin=capture&state=collected','GET',undefined,peer);
    r.actual={visible:await titles(),http:oracle.items.map(x=>x.title)};await shot('intersected-filters');
    assert.deepEqual(r.actual.visible,[b.title]);
    assert.deepEqual(r.actual.http,r.actual.visible);
  });
  await goal('cockpit-inbox-search-matches-localized-body',doc+':226-237','Inbox search matches localized body text and excludes similarly unrelated titles',async r=>{
    await home();await inbox.getByRole('searchbox').fill('Zürich');await visible(b.title).waitFor({state:'hidden'});
    r.actual={visible:await titles(),body:(await saved(a)).body};await shot('localized-body-search');
    assert.deepEqual(r.actual.visible,[a.title]);
    assert.match(r.actual.body,/Zürich/);
    assert.doesNotMatch(a.title,/Zürich/);
  });
  await goal('cockpit-inbox-group-by-origin-keeps-note-and-capture-separate',doc+':238-245,414-416','Grouping by origin shows distinct note and browser headings and places each entry in its own group',async r=>{
    await home();await id('filter-bar-open').click();await select('kn-group','origin');await id('filter-bar-apply').click();
    await page.locator('tbody th').first().waitFor();
    const lines=await page.locator('tbody tr').allInnerTexts();
    const note=lines.findIndex(x=>/^note\s+·/i.test(x)),capture=lines.findIndex(x=>/^browser\s+·/i.test(x));
    r.actual={lines,note,capture,origins:[(await saved(a)).original_snapshot.origin,(await saved(b)).original_snapshot.origin]};await shot('groups-origin');
    assert.ok(note>=0&&capture>=0&&note!==capture);
    assert.match(lines[note+1],/Depot note A/);
    assert.match(lines[capture+1],/Station (article B|reviewing C)/);
    assert.deepEqual(r.actual.origins,['note','capture']);
  });
  await goal('cockpit-inbox-clearing-bulk-selection-keeps-items',doc+':465-492; apps/cockpit/src/features/knowledge/ui/inbox-bulk-bar.tsx:22-31','Clear two bulk selections without changing either persisted entry',async r=>{
    await home();const before=await Promise.all([saved(a),saved(b)]);
    const toolbar=inbox.getByRole('toolbar',{name:'Selection'});
    const checkboxState=locator=>locator.evaluateAll(nodes=>nodes.map(node=>node.getAttribute('aria-checked')));
    r.actual={};
    const selectAndRecord=async(entry,step)=>{
      await selectEntry(entry.title).click();
      try {
        await inbox.getByRole('checkbox',{name:'Select '+entry.title,exact:true,checked:true}).waitFor();
      } finally {
        r.actual[step]={
          first:await checkboxState(selectEntry(a.title)),
          second:await checkboxState(selectEntry(b.title)),
          checked:await inbox.getByRole('checkbox',{checked:true}).count(),
          toolbar:await toolbar.isVisible(),
          inboxVisible:await inbox.isVisible(),
          samePath:new URL(page.url()).pathname===prefix+'/intake',
          archivePressed:await id('inbox-archive-toggle').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('aria-pressed'))),
          entryDetailVisible:await page.getByRole('heading',{name:entry.title,exact:true}).isVisible(),
          visibleRows:await inbox.getByRole('listitem').count()
        };
      }
    };
    await selectAndRecord(a,'firstClick');
    assert.deepEqual(r.actual.firstClick.second,['false']);
    await selectAndRecord(b,'secondClick');
    assert.deepEqual(r.actual.secondClick.first,['true']);
    assert.equal(r.actual.secondClick.checked,2);
    const selected=await toolbar.getByText('2 selected',{exact:true}).innerText();
    await toolbar.getByRole('button',{name:'Clear selection',exact:true}).click();
    await toolbar.waitFor({state:'hidden'});
    const after=await Promise.all([saved(a),saved(b)]);
    r.actual={...r.actual,selected,checked:await inbox.getByRole('checkbox',{checked:true}).count(),versions:after.map(x=>x.version),states:after.map(x=>x.state)};await shot('selection-cleared');
    assert.equal(selected,'2 selected');
    assert.equal(r.actual.checked,0);
    assert.deepEqual(after.map(x=>[x.id,x.version,x.state]),before.map(x=>[x.id,x.version,x.state]));
  });
  await goal('cockpit-inbox-original-page-link-retains-source-address',doc+':840-851','The capture detail offers the exact persisted source link without navigating to it',async r=>{
    await home();await inbox.getByRole('button',{name:b.title,exact:true}).click();
    const heading=page.getByRole('heading',{name:b.title,exact:true}).first();
    await heading.waitFor();
    await page.getByRole('button',{name:'More actions',exact:true}).click();
    const link=id('kn-inbox-openOriginal');await link.waitFor();
    const savedEntry=await saved(b);
    r.actual={web:await link.getAttribute('href'),target:await link.getAttribute('target'),http:savedEntry.original_snapshot.source_url};await shot('source-link');
    assert.equal(r.actual.web,r.actual.http);
    assert.equal(r.actual.web,original);
    assert.equal(r.actual.target,'_blank');
  });
} catch(error) {report.setup_error=String(error.message).slice(0,1000);}
finally {
  if(browser) await browser.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':report.attempts.length===6&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
