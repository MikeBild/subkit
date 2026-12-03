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

  async function logo(config, theme) {
    const path=config.logo_urls[theme];
    assert.ok(path);
    const res=await fetch(base+path,{headers:{authorization:'Bearer '+readKey},signal:AbortSignal.timeout(15000)});
    report.http.push({at:now(),path:new URL(path,base).pathname,method:'GET',status:res.status});
    assert.equal(res.status,200);
    return createHash('sha256').update(Buffer.from(await res.arrayBuffer())).digest('hex');
  }
  async function upload(theme,color) {
    const image=await page.evaluate(({color,size})=>{
      const canvas=document.createElement('canvas');
      canvas.width=size;
      canvas.height=size;
      const drawing=canvas.getContext('2d');
      drawing.fillStyle=color;
      drawing.fillRect(0,0,64,32);
      return canvas.toDataURL().split(',')[1];
    },{color,size:theme==='app-icon'?512:64});
    await page.getByTestId('branding-file-'+theme).setInputFiles({
      name:theme+'.png',mimeType:'image/png',buffer:Buffer.from(image,'base64'),
    });
    const response=await saveBranding();
    if(response.status()!==200) throw new Error('Synthetic logo fixture save returned '+response.status());
  }
  await goal('cockpit-branding-palette-preview-keeps-shell-unchanged-until-save',
    'cockpit-branding.en.md:18-20: choosing a palette updates both preview themes immediately while preserving the saved shell until Save.',async row=>{
      const readColors=()=>page.evaluate(()=>{
        const css=element=>getComputedStyle(element).getPropertyValue('--primary').trim();
        const preview=document.querySelector('[data-testid="branding-preview"]');
        return {shell:css(document.documentElement),light:css(preview.querySelector('[data-preview-theme="light"]')),
          dark:css(preview.querySelector('[data-preview-theme="dark"]'))};
      });
      const before=await read();
      const original=await readColors();
      await page.getByTestId('branding-palette-teal').click();
      await save.waitFor();
      const preview=await readColors();
      const unpublished=await read();
      await editor.screenshot({path:out+'/palette-preview.png'});
      const response=await saveBranding();
      const after=await read();
      await page.locator('html[data-brand-palette="teal"]').waitFor({state:'attached'});
      const applied=await readColors();
      row.actual={before,unpublished,after,original,preview,applied,status:response.status()};
      assert.ok(Object.values(original).every(Boolean));
      assert.equal(preview.shell,original.shell);
      assert.notEqual(preview.light,original.light);
      assert.notEqual(preview.dark,original.dark);
      assert.deepEqual(unpublished,before);
      assert.equal(response.status(),200);
      assert.equal(after.palette,'teal');
      assert.notEqual(applied.shell,original.shell);
    });

  await goal('cockpit-branding-removes-app-icon-without-clearing-logo',
    'cockpit-app.en.md:102-110 and tenant-branding-contract.ts:19-31: removing the installed app icon leaves the separate workspace logo intact.',async row=>{
      await upload('light','#118877');
      await upload('app-icon','#882266');
      const before=await read();
      const earlierLogo=await logo(before,'light');
      assert.equal(before.app_icon,true);
      assert.ok(before.app_icon_urls.icon_512);
      await page.getByTestId('branding-remove-app-icon').click();
      const response=await saveBranding();
      const after=await read();
      const laterLogo=await logo(after,'light');
      await page.reload();
      await editor.waitFor();
      await editor.screenshot({path:out+'/app-icon-removed.png'});
      row.actual={before,after,earlierLogo,laterLogo,status:response.status()};
      assert.equal(response.status(),200);
      assert.equal(after.app_icon,false);
      assert.deepEqual(after.app_icon_urls,{icon_192:null,icon_512:null});
      assert.deepEqual(after.logos,before.logos);
      assert.equal(after.palette,before.palette);
      assert.equal(laterLogo,earlierLogo);
      assert.equal(await page.getByTestId('branding-remove-app-icon').count(),0);
    });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
