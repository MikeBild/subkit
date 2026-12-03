import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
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
  report.http.push({ at: now(), path: new URL(path,base).pathname, method, status: response.status, traceId: response.headers.get('x-trace-id'), code: data?.code ?? null });
  return { status: response.status, data, response };
}
async function ok(path, method, body, options, status = 200) {
  const result = await api(path, method, body, options);
  assert.equal(result.status, status, method + ' ' + path + ' ' + (result.data?.code ?? ''));
  return result.data;
}
async function browserResponse(response) {
  report.http.push({ at: now(), path: new URL(response.url()).pathname,
    method: response.request().method(), status: response.status(), surface:'Cockpit document', traceId:(await response.allHeaders())['x-trace-id'] });
}
async function ready(page) {
  const skip = page.getByTestId('setup-skip');
  const nav = page.getByTestId('nav-settings');
  await skip.or(nav).first().waitFor({timeout: 10000});
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor();
}
async function goal(id, expected, check) {
  const row = {id, expected, status: 'inconclusive'};
  report.attempts.push(row);
  try { await check(row); row.status = 'passed'; }
  catch (error) { row.error = String(error.message); row.status = error.name === 'AssertionError' ? 'failed' : 'inconclusive'; }
}
try {
  const local = await api('/v1/identity/local-session','POST',{
    device_id:'02ad9a28-b97c-49f2-a54f-8aae4ebd9fed', device_label:'Synthetic branding audit', owner:{name:'Fixture owner'},
  },{headers:{'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim()}});
  assert.equal(local.status,200);
  prefix='/cockpit/i/'+local.data.installation_id;
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  const session={session:true};
  csrf=(await ok(prefix+'/api/v1/cockpit/bootstrap','GET',undefined,session)).csrf_token;
  browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
  const c=await browser.newContext({locale:'en-US'});
  const [name,...value]=cookie.split('=');
  await c.addCookies([{name,value:value.join('='),url:base}]);
  const page=await c.newPage();
  await page.goto(base+prefix+'/');
  await ready(page);
  await page.goto(base+prefix+'/settings?area=workspace');
  const editor=page.getByTestId('branding-settings');
  await editor.waitFor();
  const save=page.getByTestId('settings-save');
  page.setDefaultTimeout(10000);
  const memberUser=await ok(prefix+'/api/v1/identity/users','POST',
    {email:'reader@example.test',display_name:'Independent reader',role:'member',invite:{}},session,201);
  const memberInvite=await ok('/v1/identity/invites/redeem','POST',{token:memberUser.invite.plaintext_token});
  const readKey=memberInvite.api_key??(await ok(prefix+'/api/v1/identity/api-keys','POST',
    {owner_kind:'user',owner_id:memberUser.id,name:'Independent readback'},session,201)).plaintext_key;
  const read=()=>ok(branding,'GET',undefined,{key:readKey});
  async function saveBranding() {
    const [response] = await Promise.all([
      page.waitForResponse(r => r.request().method() === 'PUT' && new URL(r.url()).pathname.endsWith(branding)),
      save.click(),
    ]);
    await browserResponse(response);
    return response;
  }

  const getTenant=async()=>(await ok(prefix+'/api/v1/cockpit/bootstrap','GET',undefined,session)).tenant;
  const workspaceWrite=r=>r.method()==='PATCH'&&new URL(r.url()).pathname.endsWith('/v1/identity/workspace');
  const zone=page.getByTestId('settings-workspace-timezone');
  const language=page.getByTestId('settings-workspace-language');
  await goal('cockpit-workspace-timezone-save-reopens',
    'apps/engine/src/http/reference/notifications-and-quiet-hours.en.md:58-60. Saving the workspace timezone applies the selected value and it remains selected after reload.',async row=>{
    const before=await getTenant();
    const target=before.timezone==='Europe/Berlin'?'Europe/Paris':'Europe/Berlin';
    await zone.click();
    await page.getByTestId('settings-workspace-timezone-search').fill(target);
    await page.locator('[data-zone="'+target+'"]').click();
    const [reply]=await Promise.all([page.waitForResponse(r=>workspaceWrite(r.request())),save.click()]);
    await browserResponse(reply);
    const after=await getTenant();
    await browserResponse(await page.reload());
    await zone.waitFor();
    const shown=await zone.innerText();
    row.actual={before:before.timezone,stored:after.timezone,shown,status:reply.status()};
    await zone.screenshot({path:out+'/workspace-timezone-saved.png'});
    assert.equal(reply.status(),200);
    assert.equal(after.timezone,target);
    assert.equal(shown,target);
    assert.equal(after.language,before.language);
  });
  await goal('cockpit-workspace-discard-rename-keeps-brand',
    'apps/engine/src/http/reference/cockpit-branding.en.md:22-26 and apps/cockpit/src/features/settings/ui/settings-rows.tsx:1073-1080. Discarding a pending rename leaves the saved name, wordmark and title unchanged.',async row=>{
    const initial=await read();
    await ok(prefix+'/api'+branding,'PUT',{revision:initial.revision,display_name:'Synthetic workspace',subtitle:'Synthetic fixture',palette:'teal',logos:{light:{operation:'keep'},dark:{operation:'keep'}}},session);
    await browserResponse(await page.reload());
    const before=await getTenant();
    const field=page.getByTestId('settings-workspace-name');
    const wordmark=page.getByTestId('cockpit-wordmark-name');
    const writes=[];
    const observe=r=>{if(workspaceWrite(r)) writes.push('PATCH');};
    page.on('request',observe);
    try{
      const edited='Entwurf · 東京';
      await field.fill(edited);
      assert.equal(await field.inputValue(),edited);
      await page.getByTestId('settings-discard').click();
      const after=await getTenant();
      row.actual={before:before.display_name,stored:after.display_name,field:await field.inputValue(),wordmark:await wordmark.innerText(),title:await page.title(),writes};
      await wordmark.screenshot({path:out+'/workspace-name-discarded.png'});
      assert.deepEqual(writes,[]);
      assert.deepEqual([row.actual.stored,row.actual.field,row.actual.wordmark,row.actual.title],Array(4).fill(before.display_name));
    } finally{page.off('request',observe);}
  });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
