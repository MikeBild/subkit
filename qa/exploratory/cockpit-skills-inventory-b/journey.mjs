import { assertCategoryInventory, assertNameReversal, assertStatusGroups, casesForRun, expectedStatusGroups,
  statusGroupMismatch, verdictFor } from './cases.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import {createRequire} from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const env = process.env, base = env.QA_BASE, out = env.QA_RESULTS;
assert.equal(new URL(base).hostname, '127.0.0.1');
const reservation = process.argv[2] ? JSON.parse(readFileSync(process.argv[2], 'utf8')) : {};
const selectedCases = casesForRun(reservation.selectedCases, env.QA_PIN_TAG, env.QA_PIN_COMMIT);
if (reservation.selectedCases && reservation.goals) {
  for (const id of selectedCases) assert.ok(Object.hasOwn(reservation.goals, id), 'Unreserved case: ' + id);
}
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
  // Engine access events expose the pathname. The search assertion compares the actual query results.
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
  if (!selectedCases.includes(id)) return;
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
  const route='/v1/skills', owner={key:author}, peer={key:reader};
  const id=x=>page.getByTestId(x);
  const seed=(title,category,status,body)=>ok(route,'POST',{scope:'global',title,category,status,body},owner,201);
  const query='Zürich';
  const a=await seed('Amber inventory notes','field-notes','active',`Check the ${query} welcome list for José.`);
  const b=await seed('Blue inventory notes','dispatch','draft','Review the northern lamp ticket.');
  const inventory=(await ok(route,'GET',undefined,peer)).items;
  const ids=inventory.map(x=>x.id);
  assert.ok(ids.includes(a.id)&&ids.includes(b.id));
  page.on('response',res=>{if(new URL(res.url()).pathname.startsWith(prefix+'/api'+route)) void browserResponse(res);});
  const url=base+prefix+'/skills';
  const list=async()=>{await page.goto(url);await page.getByText(a.title,{exact:true}).waitFor();await page.getByText(b.title,{exact:true}).waitFor();};
  const collection=page.locator('[data-slot="collection"]');
  const shot=n=>page.screenshot({path:out+'/'+n+'.png'});
  const ui='apps/cockpit/src/features/knowledge/skills.tsx';
  await goal('cockpit-skills-unicode-inventory-search-b',ui,'A non-ASCII phrase from a skill body finds only the matching skill',async row=>{
    await list();
    const inventoryUrl=new URL(page.url());
    const filtered=page.waitForResponse(response=>{
      const url=new URL(response.url());
      return url.pathname.endsWith(route)&&url.searchParams.get('q')===query&&response.request().method()==='GET';
    });
    await collection.getByRole('searchbox').fill(query);
    const response=await filtered;
    await response.finished();
    assert.equal(response.status(),200,'Filtered Skills request failed');
    const matches=(await ok(route+'?view=summary&q='+encodeURIComponent(query),'GET',undefined,peer)).items;
    // The Skills usage table replaced list items in b7e7b5028.
    const titles=collection.getByRole('table').getByTestId('kn-skills-name').filter({visible:true});
    const apiMatches=matches.map(x=>x.title);
    // The completed q request is observable, but Skills exposes no search-render
    // completion signal (its loading state only covers the initial inventory).
    // Observe the entire existing 10s render allowance, independent of whether
    // titles match. A transient match must not end observation early. This is a
    // bounded observation, not a guarantee against updates after that window.
    // Preserve the final visible titles before asserting, including discrepancies.
    const deadline=Date.now()+10000;
    let rows=await titles.allInnerTexts();
    while(Date.now()<deadline){
      await new Promise(resolve=>setTimeout(resolve,100));
      rows=await titles.allInnerTexts();
    }
    row.actual={query,rows,apiMatches,apiMatchIds:matches.map(x=>x.id),detailUrl:null,readback:null};
    await shot('unicode-search');
    assert.deepEqual(row.actual.apiMatchIds,[a.id]);
    assert.deepEqual(row.actual.apiMatches,[a.title]);assert.deepEqual(row.actual.rows,row.actual.apiMatches);
    await titles.click();
    await page.waitForURL(url=>url.pathname!==inventoryUrl.pathname).catch(error=>{
      if(error.name!=='TimeoutError') throw error;
    });
    row.actual.detailUrl=page.url();
    const detailUrl=new URL(row.actual.detailUrl);
    assert.equal(detailUrl.origin,inventoryUrl.origin);
    assert.equal(detailUrl.pathname,inventoryUrl.pathname.replace(/\/$/,'')+'/'+encodeURIComponent(a.id));
    // Read the complete rendered paragraph from the opened detail, not the
    // earlier inventory response. The seeded body is plain text, not Markdown.
    const body=page.locator('.md-doc').filter({visible:true});
    await body.waitFor().catch(error=>{
      if(error.name!=='TimeoutError') throw error;
    });
    assert.equal(await body.count(),1,'Expected one visible skill body');
    row.actual.readback=await body.innerText();
    await shot('unicode-search-detail');
    assert.equal(row.actual.readback,a.body);
  });
  await goal('cockpit-skills-category-inventory-filter-b',ui,'Selecting a category shows its record and All restores the inventory',async row=>{
    // b7e7b5028 replaced list cards with the Skills usage table.
    // Read every visible title, including duplicates; never filter by fixture names.
    const titles = () => page.getByTestId('knowledge-skills')
      .getByRole('table').getByTestId('kn-skills-name').filter({visible:true}).allTextContents();
    // Category changes filter the loaded inventory locally. Let React paint without
    // waiting for an expected row: missing or extra rows are evidence, not timeouts.
    const settled = () => page.evaluate(() => new Promise(resolve =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    row.actual={category:b.category,viewports:[]};
    const viewport=page.viewportSize();
    try {
    for (const width of [1280,375]) {
      await page.setViewportSize({width,height:1150});
      await list();
      const actual={width,initial:await titles()};
      row.actual.viewports.push(actual);
      await collection.getByRole('button',{name:/^Dispatch\s*1$/}).click();
      await settled();
      actual.selected=await titles(); await shot('category-filter-'+width);
      await collection.getByRole('button',{name:/^All\s*2$/}).click();
      await settled();
      actual.restored=await titles(); await shot('category-restored-'+width);
    }
    for (const actual of row.actual.viewports) assertCategoryInventory(actual,inventory,b.category);
    } finally { await page.setViewportSize(viewport); }
  });
  await goal('cockpit-skills-status-inventory-group-b',ui,'Grouping by Status separates active and draft records under their corresponding headings',async row=>{
    // The Skills usage table renders each Skill as a table row with a name link and a
    // separate Open link to the same detail. Count each rendered row once by its name link,
    // within the region of its own group. The expected group comes from the independent
    // inventory readback; a Skill name found anywhere else never satisfies membership.
    const readback=inventory.map(({id,title,status})=>({id,title,status}));
    const expected=expectedStatusGroups(inventory);
    row.actual={readback,expected,groups:null,regions:null};
    for (const skill of [a,b]) {
      const read=readback.find(x=>x.id===skill.id);
      assert.ok(read,'Seeded Skill '+skill.id+' "'+skill.title+'" is missing from the inventory readback');
      assert.equal(read.status,skill.status,'Inventory readback status of Skill '+skill.id+' "'+skill.title+'"');
    }
    const labels=Object.keys(expected);
    const observe=async()=>{
      const groups={},regions={};
      for (const label of labels) {
        const region=collection.getByRole('region',{name:label,exact:true});
        regions[label]=await region.count();
        if (regions[label]!==1) { groups[label]=null; continue; }
        const tables=region.getByRole('table');
        if (await tables.count()!==1) { groups[label]=null; continue; }
        groups[label]=await tables.locator('tbody').getByRole('row').filter({visible:true}).evaluateAll(rows=>rows.map(tr=>{
          const links=[...tr.querySelectorAll('a[data-testid="kn-skills-name"]')]
            .filter(link=>link.checkVisibility());
          if (links.length!==1) return {id:null,title:null};
          const path=new URL(links[0].href).pathname.split('/');
          return {id:decodeURIComponent(path[path.length-1]),title:links[0].innerText.trim()};
        }));
      }
      return {groups,regions};
    };
    await list();
    await collection.locator('[data-segment="status"]').click();
    // Grouping is local state without a completion signal. Observe for the existing 10s
    // allowance; stop early only when every group equals the readback expectation.
    // The final observation is kept as evidence, including discrepancies.
    const deadline=Date.now()+10000;
    let observed=await observe();
    while(statusGroupMismatch(observed.groups,expected)!==null&&Date.now()<deadline){
      await new Promise(resolve=>setTimeout(resolve,100));
      observed=await observe();
    }
    Object.assign(row.actual,observed);
    await shot('status-group');
    assertStatusGroups(row.actual.groups,expected);
    assert.equal(labels.join(),'Active,Draft','Expected the seeded Skills in the Active and Draft groups');
  });
  // Both historical contracts act on column headers of the populated inventory.
  // Scope the check to the Skills screen so unrelated shell controls cannot satisfy it.
  async function readInventoryHeaders(row) {
    await list();
    const skills = id('knowledge-skills');
    const headers = await skills.getByRole('columnheader').allInnerTexts();
    const visibleFixtures = await Promise.all([a, b].map(skill =>
      skills.getByText(skill.title, { exact: true }).isVisible()));
    row.actual = { visibleFixtures, headers };
    if (!visibleFixtures.every(Boolean)) throw new Error('Skills inventory fixtures are not both visible');
    assert.ok(headers.length > 0, 'The populated Skills inventory has no visible column headers');
  }
  await goal('cockpit-skills-inventory-name-sort-b',ui,'Clicking the Skill header reverses the alphabetical inventory without changing membership',async row=>{
    await readInventoryHeaders(row);
    const skills = id('knowledge-skills');
    const sort = skills.getByTestId('kn-sort-name');
    const titleCells = skills.getByTestId('kn-row').locator('td:first-child');
    const tableNames = async () => (await titleCells.allInnerTexts()).map(text => text.split('\n')[0].trim());
    await sort.click();
    const first = await tableNames();
    await sort.click();
    await shot('name-sort');
    const second = await tableNames();
    row.actual = { first, second };
    assertNameReversal(first, second, [a.title, b.title]);
  });
  await goal('cockpit-skills-inventory-column-toggle-b',ui,'Turning Used in off removes its header and cells and turning it on restores them',async row=>{
    await readInventoryHeaders(row);
    const scope=id('kn-sort-scope');
    const count=()=>id('kn-row').first().locator('td').count();
    const before=await count();
    const menu=id('kn-columns');
    const item=page.getByRole('menuitemcheckbox',{name:'Used in',exact:true});
    const toggle=async()=>{
      if (await menu.getAttribute('aria-expanded') !== 'true') {
        await item.waitFor({state:'hidden'});
        await menu.click();
      }
      await item.click();
    };
    await toggle(); await scope.waitFor({state:'detached'});
    const hidden={header:await scope.count(),cells:await count()};await shot('column-hidden');
    await toggle(); await scope.waitFor({state:'attached'});
    row.actual={before,hidden,restored:{header:await scope.count(),cells:await count()}};
    assert.deepEqual(hidden,{header:0,cells:before-1});assert.deepEqual(row.actual.restored,{header:1,cells:before});
  });
  await goal('cockpit-skills-inventory-reopen-detail-b',ui,'Opening a skill row and directly reopening its URL show the same persisted skill',async row=>{
    await list();await page.getByText(a.title,{exact:true}).click();
    const heading=page.getByRole('heading',{name:a.title,exact:true}).first();
    await heading.waitFor();
    const opened=new URL(page.url()).pathname;
    await page.reload();await heading.waitFor();
    const persisted=await ok(route+'/'+a.id,'GET',undefined,peer);
    row.actual={opened,reloaded:new URL(page.url()).pathname,title:await heading.innerText(),httpTitle:persisted.title,version:persisted.version};
    await shot('detail-reopened');
    assert.ok(opened.endsWith('/skills/'+a.id));assert.equal(row.actual.reloaded,opened);assert.equal(row.actual.title,persisted.title);
  });
} catch(error) {report.setup_error=String(error.message).slice(0,1000);}
finally {
  if(browser) await browser.close();
  report.finished=now();
  report.verdict_before_log_check=verdictFor(selectedCases, report.attempts);
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
