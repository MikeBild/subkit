import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import {createRequire} from 'node:module';
const {chromium}=createRequire(import.meta.url)('playwright');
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

  const guide='apps/engine/src/http/reference/cockpit-branding.en.md';
  const form='apps/cockpit/src/features/settings/ui/branding-form.tsx';
  const field=page.getByTestId('branding-subtitle');
  const shot=async name=>{await editor.scrollIntoViewIfNeeded();await page.screenshot({path:out+'/'+name+'.png',fullPage:true});};
  const reload=async()=>{const res=await page.reload();await browserResponse(res);await editor.waitFor();};
  const preview=page.getByTestId('branding-preview');
  const reset=page.getByTestId('branding-reset');
  const palette=name=>page.getByTestId('branding-palette-'+name);
  await goal('cockpit-branding-clean-workspace-omits-reset-action',
    guide+':16-20; apps/cockpit/src/features/settings/ui/branding.tsx:182-197. The reset action is absent before customization and becomes available for a branding draft.',async row=>{
    const before=await read();
    const absent=!(await reset.isVisible());
    await field.fill('Temporary synthetic draft');
    await reset.waitFor();
    const during=await read();
    row.actual={absent,visibleWithDraft:await reset.isVisible(),before:before.revision,during:during.revision,configured:before.configured};
    await shot('branding-reset-available-with-draft');
    assert.equal(absent,true);
    assert.equal(row.actual.visibleWithDraft,true);
    assert.equal(before.configured,false);
    assert.deepEqual(during,before);
    await reload();
  });
  await goal('cockpit-branding-preview-shows-three-distinct-device-frames',
    guide+':16-20; '+form+':219-288. Preview shows light, dark and a separately labeled mobile frame.',async row=>{
    const measure=()=>preview.locator('[data-preview-theme]').evaluateAll(nodes=>nodes.map(x=>({theme:x.dataset.previewTheme,mobile:x.textContent.includes('View on a phone')})));
    const before=await read();
    await field.fill('Synthetic preview label');
    const draft=await measure();
    await preview.screenshot({path:out+'/branding-device-frames.png'});
    await reload();
    const reopened=await measure();
    const after=await read();
    row.actual={draft,reopened,unchanged:before.revision===after.revision};
    assert.deepEqual(draft,[{theme:'light',mobile:false},{theme:'dark',mobile:false},{theme:'dark',mobile:true}]);
    assert.deepEqual(reopened,draft);
    assert.deepEqual(after,before);
  });
  await goal('cockpit-branding-subtitle-field-stops-at-160',
    form+':52-68; '+guide+':14-20. Typing beyond the subtitle limit saves exactly the first 160 characters.',async row=>{
    const expected='R'.repeat(159)+'Z';
    await field.fill('');
    await field.pressSequentially(expected+'XY');
    const displayed=await field.inputValue();
    const reply=await saveBranding();
    const stored=await read();
    row.actual={displayedLength:displayed.length,last:displayed.at(-1),status:reply.status(),storedLength:stored.subtitle?.length};
    await shot('branding-subtitle-boundary');
    assert.equal(reply.status(),200);
    assert.equal(displayed,expected);
    assert.equal(stored.subtitle,expected);
  });
  await goal('cockpit-branding-keyboard-selects-one-palette',
    form+':96-122; '+guide+':16-20. A keyboard selection applies one and only one reviewed palette to the preview.',async row=>{
    const before=await read();
    const teal=palette('teal');
    await teal.focus();
    const focus=await teal.evaluate(e=>document.activeElement===e);
    await page.keyboard.press('Space');
    const selected=await page.locator('[data-testid^="branding-palette-"][data-state="on"]').evaluateAll(nodes=>nodes.map(x=>x.dataset.testid));
    const shown=await preview.locator('[data-brand-palette]').evaluateAll(nodes=>nodes.map(x=>x.dataset.brandPalette));
    const after=await read();
    row.actual={focus,selected,shown,revisionUnchanged:before.revision===after.revision};
    await shot('branding-keyboard-palette');
    assert.equal(focus,true);
    assert.deepEqual(selected,['branding-palette-teal']);
    assert.deepEqual(shown,['teal','teal','teal']);
    assert.deepEqual(after,before);
  });
  await goal('cockpit-branding-palette-save-preserves-subtitle',
    guide+':16-20,34-38. Saving a palette-only change retains the workspace subtitle after reload.',async row=>{
    await reload();
    const before=await read();
    assert.ok(before.subtitle);
    await palette('teal').click();
    const reply=await saveBranding();
    const after=await read();
    await reload();
    row.actual={status:reply.status(),palette:after.palette,subtitleSame:before.subtitle===after.subtitle,reopened:await field.inputValue()};
    await shot('branding-palette-and-subtitle');
    assert.equal(reply.status(),200);
    assert.equal(after.palette,'teal');
    assert.equal(after.subtitle,before.subtitle);
    assert.equal(row.actual.reopened,before.subtitle);
    assert.ok(after.revision>before.revision);
  });
  await goal('cockpit-branding-deprecated-name-does-not-replace-sidebar-workspace-name',
    guide+':22-26. A legacy display name can be stored through HTTP but cannot replace the Cockpit sidebar workspace name.',async row=>{
    const before=await read();
    const wordmark=page.getByTestId('cockpit-wordmark-name');
    await wordmark.waitFor();
    const start=await wordmark.innerText();
    const legacy='Synthetic retired alias';
    await ok(prefix+'/api'+branding,'PUT',{revision:before.revision,display_name:legacy,subtitle:before.subtitle,palette:before.palette,
      logos:{light:{operation:'keep'},dark:{operation:'keep'}}},session);
    const after=await read();
    await reload();
    const final=await wordmark.innerText();
    row.actual={start,final,stored:after.display_name};
    await shot('branding-wordmark-retains-workspace');
    assert.equal(after.display_name,legacy);
    assert.ok(start.length>0);
    assert.equal(final,start);
    assert.notEqual(final,legacy);
  });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===6&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
