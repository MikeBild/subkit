import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import {createRequire} from 'node:module';
import { allowWorkspaceEgress } from '../../lib/workspace-egress.mjs';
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
  await allowWorkspaceEgress({base,prefix:prefix+'/api',cookie});
  browser=await chromium.launch({...(existsSync('/usr/bin/chromium')?{executablePath:'/usr/bin/chromium'}:{}),args:['--no-sandbox']});
  const c=await browser.newContext({locale:'en-US'});
  const [name,...value]=cookie.split('=');
  await c.addCookies([{name,value:value.join('='),url:base}]);
  const page=await c.newPage();
  await page.goto(base+prefix+'/');
  await ready(page);
  page.setDefaultTimeout(10000);
  const article=page.getByTestId('docs-article').first();
  async function navigate(path) {
    const response=await page.goto(base+prefix+path);
    if(response) await browserResponse(response);
  }
  const actor=await ok(prefix+'/api/v1/identity/whoami','GET',undefined,session);
  const keyFor=async id=>(await ok(prefix+'/api/v1/identity/api-keys','POST',
    {owner_kind:'user',owner_id:id,name:'Synthetic file QA'},session,201)).plaintext_key;
  const author=await keyFor(actor.id);
  const member=await ok(prefix+'/api/v1/identity/users','POST',{email:'file-reader@example.test',display_name:'Synthetic reader',role:'member',invite:{}},session,201);
  await ok('/v1/identity/invites/redeem','POST',{token:member.invite.plaintext_token});
  const reader=await keyFor(member.id);
  const original=Buffer.from('Synthetic original aus Zürich · 東京');
  const replacement=Buffer.from('Synthetic replacement aus Bern · 大阪');
  const saved=await ok('/v1/files/inline','POST',{filename:'synthetic-original.txt',content_type:'text/plain',content_base64:original.toString('base64')},{key:author},201);
  const route='/v1/files/'+saved.id;
  const revisions=async()=>(await ok(route+'/versions','GET',undefined,{key:reader})).items.map(v=>({version:v.version,current:v.current,restored_from:v.restored_from}));
  const bytes=async(path)=>{
    const response=await fetch(base+path,{headers:{authorization:'Bearer '+reader},signal:AbortSignal.timeout(15000)});
    report.http.push({at:now(),path,method:'GET',status:response.status,traceId:response.headers.get('x-trace-id')});
    assert.equal(response.status,200);
    return createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');
  };
  const digest=b=>createHash('sha256').update(b).digest('hex');
  await navigate('/docs/maintain-sources-skills-and-files');
  const heading=article.getByRole('heading',{name:'Restore an earlier state of a file',exact:true});
  await heading.waitFor();
  const guidance=await heading.locator('xpath=following-sibling::ol[1]').innerText();
  await article.screenshot({path:out+'/restore-guide.png'});
  await navigate('/files/'+saved.id);
  await page.getByRole('heading',{name:'synthetic-original.txt',exact:true}).waitFor();
  await page.getByRole('button',{name:'More actions',exact:true}).click();
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.getByTestId('kn-files-replace').click()]);
  await chooser.setFiles({name:'synthetic-replacement.txt',mimeType:'text/plain',buffer:replacement});
  const [replace]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname.endsWith(route+'/replace')&&r.request().method()==='POST'),page.getByTestId('kn-files-replace-confirm').click()]);
  await browserResponse(replace);
  assert.equal(replace.status(),200);
  const restore=route+'/versions/1/restore';
  const current=()=>bytes(route+'/content');
  const open=async()=>{
    await page.getByTestId('kn-tab-versions').click();
    await page.getByTestId('kn-version-1').click();
    await page.getByTestId('kn-version-restore').click();
    await page.getByTestId('kn-restore-confirm').waitFor();
  };
  await goal('cockpit-file-restore-cancel-keeps-current-version',
    'apps/engine/src/http/reference/maintain-sources-skills-and-files.en.md:86-94',
    'Closing the restore confirmation without approving it sends no restore request and leaves bytes and revisions unchanged.',async row=>{
      const before={sha:await current(),versions:await revisions()};
      const sent=[];
      const watch=req=>{if(req.method()==='POST'&&new URL(req.url()).pathname.endsWith(restore)) sent.push(req.method());};
      page.on('request',watch);
      try {
        await open();
        await page.getByTestId('kn-restore-confirm-cancel').click();
        await page.getByTestId('kn-restore-confirm').waitFor({state:'hidden'});
        const after={sha:await current(),versions:await revisions()};
        row.actual={before,after,sent};
        await page.screenshot({path:out+'/restore-cancelled.png'});
        assert.equal(before.sha,digest(replacement));
        assert.deepEqual(sent,[]);
        assert.deepEqual(after,before);
      } finally {page.off('request',watch);}
    });
  await goal('cockpit-file-find-restore-via-released-guide',
    'apps/engine/src/http/reference/maintain-sources-skills-and-files.en.md:86-94',
    'The released guide names Versions. Confirming version 1 creates a new current version with the original bytes.',async row=>{
      assert.match(guidance,/Versions/);
      assert.doesNotMatch(guidance,/Usage/);
      if(await page.getByTestId('kn-restore-confirm').isVisible()){
        await page.getByTestId('kn-restore-confirm-cancel').click();
      }
      if(await page.getByTestId('kn-version-restore').isVisible()){
        await page.getByTestId('kn-version-restore').click();
      } else { await open(); }
      const [reply]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname.endsWith(restore)&&r.request().method()==='POST'),page.getByTestId('kn-restore-confirm-confirm').click()]);
      await browserResponse(reply);
      await page.getByTestId('kn-version-3').waitFor();
      const versions=await revisions();
      const sha=await current();
      const historic=await bytes(route+'/versions/2/content');
      row.actual={guidance,status:reply.status(),versions,sha,historic};
      await page.screenshot({path:out+'/restore-confirmed.png'});
      assert.equal(reply.status(),200);
      assert.equal(versions.find(v=>v.current)?.version,3);
      assert.equal(versions.find(v=>v.current)?.restored_from,1);
      assert.equal(sha,digest(original));
      assert.equal(historic,digest(replacement));
    });
} catch (error) { report.setup_error=String(error.message); }
finally {
  await browser?.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.length===2&&report.attempts.every(x=>x.status==='passed') ?
    'passed' : report.attempts.some(x=>x.status==='failed')?'failed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
