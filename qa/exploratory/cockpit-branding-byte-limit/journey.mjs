import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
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

  await goal('cockpit-branding-preserves-logo-at-byte-size-limit',
    'cockpit-branding.en.md:24 and files/branding-image.ts:38-41: 2 MiB is accepted but one byte more is refused and preserves the saved logo.', async row => {
      const cap=2*1024*1024;
      const fixture=size=>execFileSync(env.QA_IMAGE_PYTHON ?? 'python3',['-c',`
import random, sys
from io import BytesIO
from PIL import Image, PngImagePlugin
image=Image.frombytes("RGB",(830,840),random.Random(42).randbytes(830*840*3))
base=BytesIO()
meta=PngImagePlugin.PngInfo()
meta.add_text("Fixture","")
image.save(base,format="PNG",pnginfo=meta)
meta=PngImagePlugin.PngInfo()
meta.add_text("Fixture","x"*(int(sys.argv[1])-len(base.getvalue())))
result=BytesIO()
image.save(result,format="PNG",pnginfo=meta)
value=result.getvalue()
assert len(value)==int(sys.argv[1])
Image.open(BytesIO(value)).verify()
sys.stdout.buffer.write(value)
`,String(size)],{maxBuffer:3*1024*1024});
      const download = async config => {
        const path = config.logo_urls.light;
        assert.ok(path);
        const response = await fetch(base+path,{headers:{authorization:'Bearer '+readKey},signal:AbortSignal.timeout(15000)});
        report.http.push({at:now(),path:new URL(path,base).pathname,method:'GET',status:response.status});
        assert.equal(response.status,200);
        return createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');
      };
      const field=page.getByTestId('branding-file-light');
      await field.setInputFiles({name:'at-limit.png',mimeType:'image/png',buffer:fixture(cap)});
      const saved=await saveBranding();
      const acceptedBody=await saved.json();
      row.actual={accepted:saved.status(),acceptedCode:acceptedBody.code??null,limit:cap,oversized:cap+1};
      if (saved.status()!==200) {
        await page.getByTestId('branding-error').waitFor();
        await editor.screenshot({path:out+'/byte-limit-after-rejection.png'});
      }
      assert.equal(saved.status(),200);
      const before=await read();
      const digest=await download(before);
      const tooLarge=fixture(cap+1);
      await field.setInputFiles({name:'one-byte-over.png',mimeType:'image/png',buffer:tooLarge});
      await page.getByTestId('branding-error').waitFor();
      const rejected=await api(prefix+'/api'+branding,'PUT',{
        ...saved.request().postDataJSON(),revision:before.revision,
        logos:{light:{operation:'replace',mime_type:'image/png',content_base64:tooLarge.toString('base64')},dark:{operation:'keep'}},
      },session);
      const after=await read();
      const afterDigest=await download(after);
      Object.assign(row.actual,{status:rejected.status,code:rejected.data?.code,before,after,digest,afterDigest});
      await editor.screenshot({path:out+'/byte-limit-after-rejection.png'});
      assert.equal(rejected.status,400);
      assert.equal(rejected.data?.code,'branding_image_invalid');
      assert.deepEqual(after,before);
      assert.equal(afterDigest,digest);
    });

} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===1&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
