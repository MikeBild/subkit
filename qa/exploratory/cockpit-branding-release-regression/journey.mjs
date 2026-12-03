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
  const row = {id, contract, expected, status: 'inconclusive'};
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

  const manifest=()=>ok(prefix+'/manifest.webmanifest','GET',undefined,session);
  const identity=doc=>({name:doc.name,id:doc.id,start_url:doc.start_url,scope:doc.scope,display:doc.display});
  async function asset(path) {
    const response=await fetch(base+path,{headers:{cookie},signal:AbortSignal.timeout(15000)});
    report.http.push({at:now(),path:new URL(path,base).pathname,method:'GET',status:response.status});
    const bytes=Buffer.from(await response.arrayBuffer());
    return {status:response.status,type:response.headers.get('content-type'),size:bytes.length,
      sha:createHash('sha256').update(bytes).digest('hex')};
  }

  await goal('cockpit-installed-manifest-palette-keeps-application-identity',
    'cockpit-app.en.md:102-114; apps/engine/src/http/cockpit-installation-assets.ts:25-46',
    'Saving the Indigo palette updates the installed manifest theme color and leaves the application identity unchanged.',async row=>{
      const before=await manifest();
      await page.getByTestId('branding-palette-indigo').click();
      const saved=await saveBranding();
      const independent=await read();
      const after=await manifest();
      await page.reload();
      await editor.waitFor();
      await editor.screenshot({path:out+'/manifest-palette-saved.png'});
      row.actual={before:identity(before),after:identity(after),colors:[before.theme_color,after.theme_color],
        palette:independent.palette,status:saved.status()};
      assert.equal(saved.status(),200);
      assert.equal(independent.palette,'indigo');
      assert.equal(after.theme_color,'#4f46e5');
      assert.notEqual(after.theme_color,before.theme_color);
      assert.deepEqual(identity(after),identity(before));
    });

  await goal('cockpit-installed-manifest-replaces-revisioned-icon-assets',
    'cockpit-app.en.md:102-110; apps/engine/src/http/cockpit-installation-assets.ts:74-96',
    'Saving a custom icon changes the manifest asset revision. The new 512px icon is served and the previous URL becomes unavailable.',async row=>{
      const previous=await manifest();
      const icon=doc=>doc.icons.find(item=>item.sizes==='512x512'&&item.purpose==='any').src;
      const oldPath=icon(previous);
      const before=await asset(oldPath);
      const buffer=Buffer.from(await page.evaluate(()=>{
        const canvas=document.createElement('canvas');
        canvas.width=512;
        canvas.height=512;
        const drawing=canvas.getContext('2d');
        drawing.fillStyle='#229654';
        drawing.fillRect(0,0,512,512);
        return canvas.toDataURL().split(',')[1];
      }),'base64');
      await page.getByTestId('branding-file-app-icon').setInputFiles({name:'custom.png',mimeType:'image/png',buffer});
      const saved=await saveBranding();
      const config=await read();
      const next=await manifest();
      const newPath=icon(next);
      const [current,stale]=await Promise.all([asset(newPath),asset(oldPath)]);
      await page.reload();
      await editor.waitFor();
      await editor.screenshot({path:out+'/manifest-icon-saved.png'});
      row.actual={before,oldPath,newPath,current,stale,status:saved.status(),revision:config.revision};
      assert.equal(saved.status(),200);
      assert.equal(before.status,200);
      assert.equal(config.app_icon,true);
      assert.equal(new URL(newPath,base).searchParams.get('revision'),String(config.revision));
      assert.notEqual(oldPath,newPath);
      assert.equal(current.status,200);
      assert.equal(current.type,'image/png');
      assert.notEqual(current.sha,before.sha);
      assert.equal(stale.status,404);
    });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
