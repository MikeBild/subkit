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
    assert.equal(response.status(), 200);
  }

  await goal('cockpit-branding-normalizes-wide-logo-and-drops-source-metadata',
    'cockpit-branding.en.md:22: a wide PNG becomes a still PNG with maximum edge 512 and source metadata removed.', async row => {
      const fixture = execFileSync(env.QA_IMAGE_PYTHON ?? 'python3', ['-c', `
import sys
from PIL import Image, PngImagePlugin
metadata = PngImagePlugin.PngInfo()
metadata.add_text("QA-Metadata", "synthetic-only-marker")
Image.new("RGB", (1024, 256), "#118877").save(sys.stdout.buffer, format="PNG", pnginfo=metadata)
`]);
      const inspect = buffer => JSON.parse(execFileSync(env.QA_IMAGE_PYTHON ?? 'python3', ['-c', `
import json, sys
from PIL import Image
image = Image.open(sys.stdin.buffer)
image.load()
print(json.dumps(dict(size=image.size, format=image.format, frames=image.n_frames, metadata=image.info.get("QA-Metadata"))))
`], {input: buffer}));
      const original = inspect(fixture);
      if (original.metadata !== 'synthetic-only-marker' || original.size[0] !== 1024) {
        throw new Error('Fixture lacks the required dimensions or metadata');
      }
      await page.getByTestId('branding-file-light').setInputFiles({name:'wide.png',mimeType:'image/png',buffer:fixture});
      await saveBranding();
      const config = await read();
      const logo = config.logo_urls.light;
      assert.ok(logo);
      const response = await fetch(base + logo, {headers:{authorization:'Bearer ' + readKey},signal:AbortSignal.timeout(15000)});
      report.http.push({at:now(),path:new URL(logo,base).pathname,method:'GET',status:response.status});
      assert.equal(response.status, 200);
      const stored = inspect(Buffer.from(await response.arrayBuffer()));
      row.actual = {original, stored, contentType:response.headers.get('content-type')};
      await page.reload();
      await editor.waitFor();
      await editor.screenshot({path:out+'/logo-after-save.png'});
      assert.equal(row.actual.contentType,'image/png');
      assert.deepEqual(stored,{size:[512,128],format:'PNG',frames:1,metadata:null});
    });

  await goal('cockpit-branding-palette-preserves-semantic-status-colors',
    'cockpit-branding.en.md:24: changing the palette changes the primary color, while success and error colors stay fixed.', async row => {
      const colors = () => page.evaluate(() => {
        const styles = getComputedStyle(document.documentElement);
        return Object.fromEntries(['primary','success','destructive'].map(name => [name,styles.getPropertyValue('--'+name).trim()]));
      });
      const before = await colors();
      const teal = page.getByTestId('branding-palette-teal');
      await teal.click();
      await saveBranding();
      const saved = await read();
      await page.reload();
      await page.locator('html[data-brand-palette="teal"]').waitFor({state:'attached'});
      const after = await colors();
      row.actual = {before,after,palette:saved.palette};
      await editor.screenshot({path:out+'/palette-after-save.png'});
      assert.equal(saved.palette,'teal');
      assert.ok(Object.values(before).every(Boolean) && Object.values(after).every(Boolean));
      assert.notEqual(after.primary,before.primary);
      assert.equal(after.success,before.success);
      assert.equal(after.destructive,before.destructive);
    });

} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
