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

  async function imageAt(path) {
    assert.ok(path);
    const res=await fetch(base+path,{headers:{authorization:'Bearer '+readKey},signal:AbortSignal.timeout(15000)});
    report.http.push({at:now(),path:new URL(path,base).pathname,method:'GET',status:res.status});
    assert.equal(res.status,200);
    const bytes=Buffer.from(await res.arrayBuffer());
    return JSON.parse(execFileSync('python3',['-c',`
import json, sys
from io import BytesIO
from PIL import Image
image=Image.open(BytesIO(sys.stdin.buffer.read()))
pixels=image.convert("RGBA")
print(json.dumps(dict(format=image.format, size=image.size, orientation=image.getexif().get(274), top=pixels.getpixel((image.width//2,image.height//4)), bottom=pixels.getpixel((image.width//2,3*image.height//4)))))
`],{input:bytes}));
  }
  async function saveImage(field,name,mimeType,buffer) {
    await page.getByTestId(field).setInputFiles({name,mimeType,buffer});
    const alert=page.getByTestId('branding-error');
    await save.or(alert).first().waitFor();
    if(await alert.isVisible()) {
      await editor.screenshot({path:out+'/upload-refused.png'});
      throw new Error('Cockpit refused the image before save: '+await alert.innerText());
    }
    return saveBranding();
  }

  await goal('cockpit-branding-normalizes-webp-with-transparent-pixels',
    'cockpit-branding.en.md:24; apps/engine/src/files/branding-image.ts:379-393',
    'A still WebP with transparent and opaque regions is stored as a PNG with the same transparency.',async row=>{
      const webp=execFileSync('python3',['-c',`
import sys
from PIL import Image
image=Image.new("RGBA",(80,40),(0,0,0,0))
image.paste((25,135,90,255),(0,20,80,40))
image.save(sys.stdout.buffer,format="WEBP",lossless=True)
`]);
      const saved=await saveImage('branding-file-light','transparent.webp','image/webp',webp);
      const config=await read();
      row.actual={status:saved.status(),config};
      assert.equal(saved.status(),200);
      const normalized=await imageAt(config.logo_urls.light);
      row.actual.normalized=normalized;
      await page.reload();
      await editor.waitFor();
      await editor.screenshot({path:out+'/transparent-logo.png'});
      assert.equal(normalized.format,'PNG');
      assert.deepEqual(normalized.size,[80,40]);
      assert.equal(normalized.top[3],0);
      assert.equal(normalized.bottom[3],255);
    });

  await goal('cockpit-branding-trims-outer-subtitle-whitespace',
    'cockpit-branding.en.md:16-20; apps/engine/src/identity/tenant-branding-contract.ts:19-24',
    'Saving the subtitle strips outer whitespace and retains its Unicode text and internal spaces.',async row=>{
      const field=page.getByTestId('branding-subtitle');
      const original='  Grüße  aus 東京  ';
      const expected='Grüße  aus 東京';
      const before=await read();
      await field.fill(original);
      await save.waitFor();
      const response=await saveBranding();
      const after=await read();
      await page.reload();
      await editor.waitFor();
      const displayed=await field.inputValue();
      await editor.screenshot({path:out+'/trimmed-subtitle.png'});
      row.actual={before,after,displayed,status:response.status()};
      assert.equal(response.status(),200);
      assert.equal(after.subtitle,expected);
      assert.equal(displayed,expected);
      assert.deepEqual(after.logos,before.logos);
      assert.equal(after.palette,before.palette);
    });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
