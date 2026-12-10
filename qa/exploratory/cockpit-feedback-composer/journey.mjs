import { observeBrowserStartup } from '../../lib/browser-readiness.mjs';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import {createRequire} from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
const env = process.env, base = env.QA_BASE, out = env.QA_RESULTS;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), http: [], attempts: [], surface: 'Cockpit Chromium plus independent HTTP reads' };
let browser, cookie, csrf, prefix;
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
  const installedState = await c.storageState();
  const guide='apps/engine/src/http/reference/send-feedback.en.md';
  const ui='apps/cockpit/src/features/feedback/feedback-dialog.tsx';
  const identity=await ok(prefix+'/api/v1/identity/whoami','GET',undefined,session);
  const member=await ok(prefix+'/api/v1/identity/users','POST',{email:'feedback-reader@example.test',display_name:'Independent reader',role:'member',invite:{}},session,201);
  await ok('/v1/identity/invites/redeem','POST',{token:member.invite.plaintext_token});
  assert.notEqual(identity.id,member.id);
  const key=(await ok(prefix+'/api/v1/identity/api-keys','POST',{owner_kind:'user',owner_id:member.id,name:'Independent feedback inventory reader'},session,201)).plaintext_key;
  const inventory=async()=> (await ok('/v1/intake/items','GET',undefined,{key})).items.map(row=>row.id).sort();
  function openGoal(id,expectation,fn) {
    return goal(id,expectation,async row=>{
      const before=await inventory();
      const ctx=await browser.newContext({storageState:installedState,locale:'en-US',viewport:{width:1440,height:1000}});
      const tab=await ctx.newPage();
      const startup=observeBrowserStartup(tab);
      const writes=[];
      tab.on('request',req=>{if(req.method()==='POST'&&/\/v1\/feedback(?:\/|$)/.test(new URL(req.url()).pathname)) writes.push(req.method());});
      try {
        const who = await ctx.request.get(base+prefix+'/api/v1/identity/whoami');
        if (who.status() !== 200) throw new Error('Installation session readback returned HTTP '+who.status());
        if ((await who.json()).id !== identity.id) throw new Error('Installation session belongs to a different member');
        const landing = await tab.goto(base+prefix+'/');
        await browserResponse(landing);
        row.landing = {status:landing.status(),path:new URL(tab.url()).pathname.replace(prefix,'/installation')};
        try { await ready(tab); } catch (error) {
          row.startup = await startup();
          throw error;
        }
        await tab.getByTestId('nav-settings').click();
        await tab.getByTestId('settings-area-nav-help').click();
        await tab.getByTestId('settings-help-report-open').click();
        const dialog=tab.getByTestId('feedback');
        await dialog.waitFor();
        await fn({tab,dialog,shot:()=>dialog.screenshot({path:out+'/'+id+'.png'}),row});
        row.actual.independent={before,after:await inventory(),writes};
        assert.deepEqual(writes,[]);
        assert.deepEqual(row.actual.independent.after,before);
      } finally {await ctx.close();}
    });
  }
  const attachment=name=>({name,mimeType:'text/plain',buffer:Buffer.from('Synthetic evidence from '+name)});
  const fileNames=dialog=>dialog.locator('[data-testid^="feedback-file-"]').evaluateAll(nodes=>nodes
    .filter(x=>/^feedback-file-\d+$/.test(x.dataset.testid??'')).map(x=>x.textContent.trim()));
  await openGoal('cockpit-feedback-kind-selection-keeps-draft-text',
    guide+':20-27 and '+ui+':257-286. Switching feedback type retains the typed message and changes the prompt.',async ({dialog,shot,row})=>{
    const message=dialog.getByTestId('feedback-message');
    const text='Synthetic feedback about the timetable.';
    await message.fill(text);
    await dialog.getByTestId('feedback-kind-idea').click();
    const idea=await message.getAttribute('placeholder');
    await dialog.getByTestId('feedback-kind-other').click();
    const other=await message.getAttribute('placeholder');
    row.actual={idea,other,text:await message.inputValue(),pressed:await dialog.getByTestId('feedback-kind-other').getAttribute('aria-pressed')};
    await shot();
    assert.equal(row.actual.text,text);
    assert.equal(row.actual.pressed,'true');
    assert.equal(idea,'How would this help you?');
    assert.equal(other,'What would you like to tell us?');
  });
  await openGoal('cockpit-feedback-whitespace-does-not-enable-send',
    guide+':22-27 and '+ui+':429-439. Blank feedback cannot be sent, but a substantive message enables Send.',async ({dialog,shot,row})=>{
    const message=dialog.getByTestId('feedback-message'), send=dialog.getByTestId('feedback-submit');
    await message.fill('  \n  ');
    const blank=await send.isDisabled();
    await message.fill('Synthetic actionable suggestion.');
    const filled=await send.isEnabled();
    await message.fill('   ');
    row.actual={blank,filled,cleared:await send.isDisabled()};
    await shot();
    assert.deepEqual(row.actual,{blank:true,filled:true,cleared:true});
  });
  await openGoal('cockpit-feedback-removes-only-selected-attachment',
    guide+':24-27 and '+ui+':309-329. Removing one file keeps the other selected file and the message.',async ({dialog,shot,row})=>{
    const text='Synthetic file selection.';
    await dialog.getByTestId('feedback-message').fill(text);
    await dialog.getByTestId('feedback-file-input').setInputFiles(['first.txt','second.txt'].map(attachment));
    await dialog.getByTestId('feedback-file-1').waitFor();
    const before=await fileNames(dialog);
    await dialog.getByTestId('feedback-file-remove-0').click();
    row.actual={before,after:await fileNames(dialog),text:await dialog.getByTestId('feedback-message').inputValue()};
    await shot();
    assert.deepEqual(row.actual,{before:['first.txt','second.txt'],after:['second.txt'],text});
  });
  await openGoal('cockpit-feedback-fourth-file-does-not-replace-first-three',
    guide+':23-26 and '+ui+':184-202. The three-file client limit leaves the first three files intact and reports the rejected fourth.',async ({dialog,shot,row})=>{
    const first=['one.txt','two.txt','three.txt'];
    const input=dialog.getByTestId('feedback-file-input');
    await input.setInputFiles(first.map(attachment));
    await dialog.getByTestId('feedback-file-2').waitFor();
    await input.setInputFiles(attachment('four.txt'));
    const error=dialog.getByTestId('feedback-attach-error');
    await error.waitFor();
    row.actual={retained:await fileNames(dialog),notice:await error.innerText()};
    await shot();
    assert.deepEqual(row.actual.retained,first);
    assert.match(row.actual.notice,/3|three/i);
  });
  await openGoal('cockpit-feedback-diagnostics-preview-does-not-toggle-consent',
    guide+':25-26,35-44 and '+ui+':359-383. Viewing diagnostics while opt-out is selected does not opt the user back in.',async ({dialog,shot,row})=>{
    const opts=dialog.getByTestId('feedback-diagnostics');
    if(await opts.getAttribute('aria-checked')==='true') await opts.click();
    const before=await opts.getAttribute('aria-checked');
    const view=dialog.getByTestId('feedback-diagnostics-view');
    await view.click();
    await dialog.getByTestId('feedback-diagnostics-preview').waitFor();
    row.actual={before,after:await opts.getAttribute('aria-checked'),expanded:await view.getAttribute('aria-expanded')};
    await shot();
    assert.deepEqual(row.actual,{before:'false',after:'false',expanded:'true'});
  });
  await openGoal('cockpit-feedback-browser-composer-omits-desktop-screenshot',
    guide+':59-65 and '+ui+':243,330-349. The browser composer exposes file attachments without offering native Desktop screenshot capture.',async ({dialog,shot,row})=>{
    await dialog.getByTestId('feedback-file-input').setInputFiles(attachment('browser-note.txt'));
    await dialog.getByTestId('feedback-file-0').waitFor();
    row.actual={files:await fileNames(dialog),fileControl:await dialog.getByTestId('feedback-attach').isVisible(),
      desktopCapture:await dialog.getByTestId('feedback-screenshot').count(),desktopBlock:await dialog.getByTestId('feedback-screenshot-block').count()};
    await shot();
    assert.deepEqual(row.actual,{files:['browser-note.txt'],fileControl:true,desktopCapture:0,desktopBlock:0});
  });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===6&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
