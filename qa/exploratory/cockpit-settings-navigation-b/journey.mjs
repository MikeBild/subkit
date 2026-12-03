import { randomUUID } from 'node:crypto';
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
  report.http.push({ at: now(), path, method, status: response.status, traceId: response.headers.get('x-trace-id'), code: data?.code ?? null });
  return { status: response.status, data, response };
}
async function ok(path, method, body, options, status = 200) {
  const result = await api(path, method, body, options);
  assert.equal(result.status, status, method + ' ' + path + ' ' + (result.data?.code ?? ''));
  return result.data;
}
async function browserResponse(response) {
  report.http.push({ at: now(), path: new URL(response.url()).pathname,
    method: response.request().method(), status: response.status(), surface:'Cockpit document', traceId: (await response.allHeaders())['x-trace-id'] });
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
    device_id:randomUUID(), device_label:'Synthetic settings navigation', owner:{name:'Fixture owner'},
  },{headers:{'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim()}});
  assert.equal(local.status,200);
  prefix='/cockpit/i/'+local.data.installation_id;
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  const session={session:true};
  csrf=(await ok(prefix+'/api/v1/cockpit/bootstrap','GET',undefined,session)).csrf_token;
  browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
  const c=await browser.newContext({locale:'en-US',viewport:{width:1600,height:1000}});
  const [name,...value]=cookie.split('=');
  await c.addCookies([{name,value:value.join('='),url:base}]);
  const page=await c.newPage();
  await page.goto(base+prefix+'/');
  await ready(page);
  page.setDefaultTimeout(10000);
  const shell='apps/cockpit/src/features/settings/ui/settings-frame.tsx';
  const help='apps/cockpit/src/features/settings/ui/settings-help.tsx';
  const settings=base+prefix+'/settings';
  const panel=(tab,id)=>tab.getByTestId('settings-area-'+id);
  const link=(tab,id)=>tab.getByTestId('settings-area-nav-'+id);
  const area=tab=>new URL(tab.url()).searchParams.get('area');
  const wait=async(tab,id)=>panel(tab,id).waitFor({timeout:10000});
  const direct=async(tab,id)=>{
    const response=await tab.goto(settings+'?area='+id,{waitUntil:'domcontentloaded'});
    await browserResponse(response);await wait(tab,id);
  };
  const nav=async(tab,id)=>{
    await link(tab,id).click({timeout:10000});await wait(tab,id);
  };
  const shot=(tab,name)=>tab.screenshot({path:out+'/'+name+'.png'});
  async function fresh(viewport,fn){
    const independent=await browser.newContext({locale:'en-US',viewport});
    await independent.addCookies([{name,value:value.join('='),url:base}]);
    try{return await fn(await independent.newPage());}finally{await independent.close();}
  }
  const wide={width:1600,height:1000}, narrow={width:600,height:860};
  await goal('cockpit-settings-wide-navigation-marks-only-current-area',shell+':180-213',
    'Exactly one wide Settings sidebar link has aria-current, and it moves with the chosen panel.',async row=>{
    await direct(page,'profile');
    const selected=tab=>tab.getByTestId('settings-area-nav').locator('[aria-current="page"]').evaluateAll(el=>el.map(a=>a.dataset.testid));
    const before=await selected(page);
    await nav(page,'workspace');const after=await selected(page);
    const independent=await fresh(wide,async tab=>{await direct(tab,'workspace');return selected(tab);});
    row.actual={before,after,independent,workspace:await panel(page,'workspace').isVisible()};
    await shot(page,'wide-current-workspace');
    assert.deepEqual(before,['settings-area-nav-profile']);assert.deepEqual(after,['settings-area-nav-workspace']);
    assert.deepEqual(independent,after);assert.equal(row.actual.workspace,true);
  });
  await goal('cockpit-settings-narrow-picker-opens-workspace-without-sidebar',shell+':146-182',
    'Compact settings uses its area picker instead of the sidebar and opens the chosen Workspace area.',async row=>{
    const actual=await fresh(narrow,async tab=>{
      await direct(tab,'profile');
      const trigger=tab.getByTestId('settings-area-select-trigger');
      const initial=await trigger.innerText();
      await trigger.click();await tab.getByTestId('settings-area-select-workspace').click();
      await wait(tab,'workspace');
      await shot(tab,'compact-workspace-picker');
      return {initial,chosen:await trigger.innerText(),sidebarVisible:await tab.getByTestId('settings-area-nav').isVisible(),area:area(tab)};
    });
    const control=await fresh(narrow,async tab=>{await direct(tab,'workspace');return tab.getByTestId('settings-area-select-trigger').innerText();});
    row.actual={actual,control};
    assert.equal(actual.sidebarVisible,false);assert.equal(actual.area,'workspace');
    assert.notEqual(actual.initial,actual.chosen);assert.equal(actual.chosen,control);
  });
  await goal('cockpit-settings-history-restores-previous-area-and-forward-panel',shell+':188-206; apps/cockpit/src/app/links.ts:189-204',
    'The URL and rendered panel follow browser Back and Forward between distinct Settings areas.',async row=>{
    await direct(page,'profile');await nav(page,'workspace');await nav(page,'help');
    const back=await page.goBack();if(back)await browserResponse(back);
    await wait(page,'workspace');const previous=area(page);
    const forward=await page.goForward();if(forward)await browserResponse(forward);
    await wait(page,'help');const next=area(page);
    const independent=await fresh(wide,async tab=>{await direct(tab,'help');return area(tab);});
    row.actual={previous,next,independent};
    await shot(page,'history-forward-help');
    assert.deepEqual(row.actual,{previous:'workspace',next:'help',independent:'help'});
  });
  await goal('cockpit-settings-workspace-link-reopens-in-independent-context',
    'apps/engine/src/http/reference/cockpit-branding.en.md:14-25; '+shell+':188-205',
    'A copied workspace-area link reopens that panel and shows the same saved name as the session bootstrap.',async row=>{
    await direct(page,'profile');
    const href=await link(page,'workspace').getAttribute('href');
    const url=new URL(href,page.url());
    const readback=(await ok(prefix+'/api/v1/cockpit/bootstrap','GET',undefined,session)).tenant;
    const reopened=await fresh(wide,async tab=>{
      const response=await tab.goto(url.href,{waitUntil:'domcontentloaded'});await browserResponse(response);
      await wait(tab,'workspace');return {area:area(tab),name:await tab.getByTestId('settings-workspace-name').inputValue()};
    });
    row.actual={reopened,saved:readback.display_name??readback.name,linkArea:url.searchParams.get('area')};
    assert.equal(row.actual.linkArea,'workspace');assert.equal(reopened.area,'workspace');
    assert.ok(row.actual.saved);assert.equal(reopened.name,row.actual.saved);
  });
  await goal('cockpit-settings-help-opens-documentation-index-through-local-installation',help+':10-24',
    'The Settings Help documentation action opens the real documentation index inside the same Cockpit installation.',async row=>{
    await direct(page,'help');
    const target=page.getByTestId('settings-help-docs-open');
    const href=new URL(await target.getAttribute('href'),page.url());
    const [response]=await Promise.all([page.waitForNavigation({waitUntil:'domcontentloaded'}),target.click()]);
    if(response)await browserResponse(response);
    await page.getByTestId('docs-search').waitFor({timeout:10000});
    const second=await fresh(wide,async tab=>{
      const verified=await tab.goto(href.href,{waitUntil:'domcontentloaded'});
      await browserResponse(verified);await tab.getByTestId('docs-search').waitFor({timeout:10000});
      return new URL(tab.url()).pathname;
    });
    row.actual={href:href.pathname,reopened:second,clicked:new URL(page.url()).pathname};
    await shot(page,'settings-help-docs-index');
    assert.equal(href.pathname,prefix+'/docs');assert.equal(row.actual.clicked,href.pathname);assert.equal(second,href.pathname);
  });
  await goal('cockpit-settings-help-report-opens-bug-composer-without-sending',help+':24-36; apps/cockpit/src/features/feedback/feedback-dialog.tsx:248-283,426-436',
    'The Settings Report action opens the feedback composer in bug mode with diagnostics selected; dismissing it leaves Settings in place without submission.',async row=>{
    await direct(page,'help');
    const original=page.url();
    const submissions=[];
    const handle=req=>{if(req.method()==='POST'&&new URL(req.url()).pathname.includes('/feedback'))submissions.push(true);};
    page.on('request',handle);
    try {
      await page.getByTestId('settings-help-report-open').click();
      const dialog=page.getByTestId('feedback');await dialog.waitFor();
      const bug=await page.getByTestId('feedback-kind-bug').getAttribute('aria-pressed');
      const diagnostics=await page.getByTestId('feedback-diagnostics').getAttribute('aria-checked');
      const disabled=await page.getByTestId('feedback-submit').isDisabled();
      await shot(page,'settings-help-report-mode');
      await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
      row.actual={bug,diagnostics,disabled,same:page.url()===original,submissions:submissions.length};
      assert.equal(bug,'true');assert.equal(diagnostics,'true');assert.equal(disabled,true);
      assert.equal(row.actual.same,true);assert.equal(row.actual.submissions,0);
    } finally {page.off('request',handle);}
  });
} catch(error) { report.setup_error=String(error.message).slice(0,900); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
