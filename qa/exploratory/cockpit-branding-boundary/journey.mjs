import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
const env = process.env, base = env.QA_BASE, out = env.QA_RESULTS;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), http: [], attempts: [], surface: 'Cockpit Chromium plus independent HTTP reads' };
let browser, owner, cookie, csrf, prefix;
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
async function goal(id, expected, check) {
  const row = {id, expected, status: 'inconclusive'};
  report.attempts.push(row);
  try { await check(row); row.status = 'passed'; }
  catch (error) { row.error = String(error.message); row.status = error.name === 'AssertionError' ? 'failed' : 'inconclusive'; }
}
async function icon(page, size, color) {
  return Buffer.from(await page.evaluate(({size, color}) => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, size, size);
    return canvas.toDataURL().split(',')[1];
  }, {size,color}), 'base64');
}
const sane = value => ({revision:value.revision, subtitle:value.subtitle, app_icon_urls:value.app_icon_urls});
try {
  const local = await api('/v1/identity/local-session','POST',{
    device_id:'02ad9a28-b97c-49f2-a54f-8aae4ebd9fed', device_label:'Synthetic branding audit', owner:{name:'Fixture owner'},
  },{headers:{'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim()}});
  assert.equal(local.status,200);
  prefix='/cockpit/i/'+local.data.installation_id;
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  const session={session:true};
  csrf=(await ok(prefix+'/api/v1/cockpit/bootstrap','GET',undefined,session)).csrf_token;
  const who=await ok(prefix+'/api/v1/identity/whoami','GET',undefined,session);
  owner=(await ok(prefix+'/api/v1/identity/api-keys','POST',{owner_kind:'user',owner_id:who.id,name:'Branding observer'},session,201)).plaintext_key;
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
  const field=page.getByTestId('branding-file-app-icon');
  const save=page.getByTestId('settings-save');
  page.setDefaultTimeout(10000);
  const memberUser=await ok(prefix+'/api/v1/identity/users','POST',
    {email:'reader@example.test',display_name:'Independent reader',role:'member',invite:{}},session,201);
  const memberInvite=await ok('/v1/identity/invites/redeem','POST',{token:memberUser.invite.plaintext_token});
  const readKey=memberInvite.api_key??(await ok(prefix+'/api/v1/identity/api-keys','POST',
    {owner_kind:'user',owner_id:memberUser.id,name:'Independent readback'},session,201)).plaintext_key;
  const read=()=>ok(branding,'GET',undefined,{key:readKey});
  await goal('cockpit-branding-icon-minimum-square-size',
    'cockpit-app.en.md:102-110: a 512px square is saved, while a 511px square is rejected and does not replace it.',async row=>{
    const positive=await icon(page,512,'#008877');
    const smaller=await icon(page,511,'#883366');
    await field.setInputFiles({name:'valid.png',mimeType:'image/png',buffer:positive});
    await save.waitFor();
    await editor.screenshot({path:out+'/icon-draft-before-save.png'});
    const [saved]=await Promise.all([
      page.waitForResponse(r=>r.request().method()==='PUT'&&new URL(r.url()).pathname.endsWith(branding)),
      save.click(),
    ]);
    await browserResponse(saved);
    assert.equal(saved.status(),200);
    const before=sane(await read());
    assert.ok(before.app_icon_urls.icon_512);
    await field.setInputFiles({name:'too-small.png',mimeType:'image/png',buffer:smaller});
    await page.getByTestId('branding-error').waitFor();
    const update=saved.request().postDataJSON();
    const rejected=await api(branding,'PUT',{...update,revision:before.revision,
      app_icon:{operation:'replace',mime_type:'image/png',content_base64:smaller.toString('base64')}},
      {key:owner});
    const after=sane(await read());
    row.actual={before,after,status:rejected.status,code:rejected.data?.code};
    await editor.screenshot({path:out+'/icon-after-action.png'});
    assert.equal(rejected.status,400);
    assert.equal(row.actual.code,'branding_image_invalid');
    assert.deepEqual(after,before);
  });

} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===1&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
