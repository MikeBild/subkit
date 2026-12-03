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

  await goal('cockpit-branding-clear-optional-subtitle-without-reset',
    'cockpit-branding.en.md:16-20,30-32: clearing the optional subtitle preserves the saved wordmark.', async row => {
      const initial = await read();
      const displayName = 'QA Werkstatt';
      const oldSubtitle = 'Übergabe · 東京';
      await ok(prefix+'/api'+branding,'PUT',{
        revision:initial.revision,display_name:displayName,subtitle:oldSubtitle,palette:'teal',
        logos:{light:{operation:'keep'},dark:{operation:'keep'}},
      },session);
      const before = await read();
      await page.reload();
      await editor.waitFor();
      const field = page.getByTestId('branding-subtitle');
      assert.equal(await field.inputValue(),oldSubtitle);
      assert.equal(before.display_name,displayName);
      await field.fill('');
      const response = await saveBranding();
      const after = await read();
      await page.reload();
      await editor.waitFor();
      const fieldAfter = await field.inputValue();
      row.actual = {status:response.status(),before,after,fieldAfter};
      await editor.screenshot({path:out+'/subtitle-after-clear.png'});
      assert.equal(response.status(),200);
      assert.equal(fieldAfter,'');
      assert.equal(after.subtitle,null);
      assert.equal(after.display_name,displayName);
      assert.equal(after.palette,before.palette);
      assert.ok(after.revision>before.revision);
    });

  await goal('cockpit-branding-refuses-animated-webp-and-keeps-still-logo',
    'cockpit-branding.en.md:24 and files/branding-image.ts:38-41: a still WebP saves, while animation is refused with branding_image_invalid and keeps the previous revision and logo.', async row => {
      const fixture = (animated) => execFileSync('python3',['-c',`
import sys
from io import BytesIO
from PIL import Image
image = Image.new("RGB",(64,32),"teal")
output = BytesIO()
if sys.argv[1] == "animated":
    image.save(output, format="WEBP", save_all=True, append_images=[Image.new("RGB",(64,32),"orange")], duration=200, loop=0)
    assert Image.open(BytesIO(output.getvalue())).n_frames == 2
else:
    image.save(output, format="WEBP")
    assert Image.open(BytesIO(output.getvalue())).n_frames == 1
sys.stdout.buffer.write(output.getvalue())
`,animated?'animated':'still']);
      const download = async config => {
        const path = config.logo_urls.light;
        assert.ok(path);
        const response = await fetch(base+path,{headers:{authorization:'Bearer '+readKey},signal:AbortSignal.timeout(15000)});
        report.http.push({at:now(),path:new URL(path,base).pathname,method:'GET',status:response.status});
        assert.equal(response.status,200);
        return createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');
      };
      const field = page.getByTestId('branding-file-light');
      await field.setInputFiles({name:'still.webp',mimeType:'image/webp',buffer:fixture(false)});
      const saved = await saveBranding();
      assert.equal(saved.status(),200);
      const before = await read();
      const previousDigest = await download(before);
      await field.setInputFiles({name:'animated.webp',mimeType:'image/webp',buffer:fixture(true)});
      const rejected = await saveBranding();
      const payload = await rejected.json();
      const after = await read();
      const resultingDigest = await download(after);
      const alert = page.getByTestId('branding-error');
      row.actual = {status:rejected.status(),code:payload.code,before,after,previousDigest,resultingDigest};
      if (rejected.status()===400) await alert.waitFor();
      await editor.screenshot({path:out+'/animated-webp-after-save.png'});
      assert.equal(rejected.status(),400);
      assert.equal(payload.code,'branding_image_invalid');
      assert.deepEqual(after,before);
      assert.equal(resultingDigest,previousDigest);
    });

} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
