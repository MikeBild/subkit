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
    device_id:'02ad9a28-b97c-49f2-a54f-8aae4ebd9fed', device_label:'Synthetic notification audit', owner:{name:'Fixture owner'},
  },{headers:{'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim()}});
  assert.equal(local.status,200);
  prefix='/cockpit/i/'+local.data.installation_id;
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  const session={session:true};
  csrf=(await ok(prefix+'/api/v1/cockpit/bootstrap','GET',undefined,session)).csrf_token;
  browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']});
  const c=await browser.newContext({locale:'en-US',viewport:{width:1440,height:1150}});
  const [name,...value]=cookie.split('=');
  await c.addCookies([{name,value:value.join('='),url:base}]);
  const page=await c.newPage();
  await page.goto(base+prefix+'/');
  await ready(page);
  page.setDefaultTimeout(10000);
  const actor=await ok(prefix+'/api/v1/identity/whoami','GET',undefined,session);
  const keyFor=async id=>(await ok(prefix+'/api/v1/identity/api-keys','POST',
    {owner_kind:'user',owner_id:id,name:'Synthetic notification QA'},session,201)).plaintext_key;
  const author=await keyFor(actor.id);
  const member=await ok(prefix+'/api/v1/identity/users','POST',{email:'notification-reader@example.test',display_name:'Synthetic reader',role:'member',invite:{}},session,201);
  await ok('/v1/identity/invites/redeem','POST',{token:member.invite.plaintext_token});
  const reader=await keyFor(member.id);
  const route='/v1/notifications';
  const read=async(kind)=>(await ok(route+'/'+kind,'GET',undefined,{key:reader})).items;
  const channel=(platform,channel_id)=>ok(route+'/channels','POST',{platform,workspace_id:'qa-fixture',channel_id},{key:author},201);
  const rule=(name,destination,active=true)=>ok(route+'/rules','POST',{
    name,event_pattern:'execution.failed',severity:'error',target_workspace_id:destination.workspace_id,target_channel_id:destination.channel_id,active,
  },{key:author},201);
  const slack=await channel('slack','synthetic-slack'), teams=await channel('teams','synthetic-teams');
  const first=await rule('Équipe 東京',slack),second=await rule('Neighboring team',teams,false);
  const settings=page.getByTestId('admin-notifications');
  const rulesSection=page.getByTestId('notifications-rules');
  const id=x=>page.getByTestId(x);
  const row=name=>settings.getByText(name,{exact:true});
  const shot=name=>page.screenshot({path:out+'/'+name+'.png'});
  const open=async()=>{
    await page.goto(base+prefix+'/settings?area=notifications');
    await id('settings-notification-more-toggle').click();
    await settings.waitFor();
    await row(first.name).first().waitFor();
  };
  page.on('response',res=>{
    if(new URL(res.url()).pathname.includes('/api/v1/notifications/')) void browserResponse(res);
  });
  const ui='apps/cockpit/src/features/settings/ui/notification-settings.tsx';
  const current=async(r)=>(await read('rules')).find(x=>x.id===r.id);
  const form=id('notifications-rule-dialog');
  const clean=x=>Object.fromEntries(Object.entries(x).filter(([k])=>k!=='updated_at'));
  await goal('cockpit-notification-rule-search-finds-localized-name',ui+':213-223,357-370',
    'Case-insensitive localized rule search keeps the matching rule and filters out its sibling without altering stored rules.',async rowData=>{
    await open();await row(second.name).first().waitFor();
    await id('notifications-rules-search').fill('éQUIPE 東京');
    await row(second.name).first().waitFor({state:'hidden'});
    await shot('rule-localized-search');
    rowData.actual={shown:await row(first.name).first().isVisible(),excluded:!await row(second.name).first().isVisible(),stored:(await read('rules')).map(r=>r.id)};
    assert.equal(rowData.actual.shown,true);assert.equal(rowData.actual.excluded,true);assert.ok([first.id,second.id].every(x=>rowData.actual.stored.includes(x)));
  });
  await goal('cockpit-notification-channel-search-finds-platform',ui+':224-230,408-420',
    'Search by platform leaves the Slack destination visible, excludes Teams and does not change capability or stored channels.',async rowData=>{
    await open();
    const tab=id('notifications-channels');
    const teamsRow=tab.getByText('synthetic-teams',{exact:true}).filter({visible:true});
    const slackRow=tab.getByText('synthetic-slack',{exact:true}).filter({visible:true});
    await teamsRow.waitFor();
    await id('notifications-channels-search').fill('slACK');
    await teamsRow.waitFor({state:'hidden'});
    await shot('channel-platform-search');
    rowData.actual={shown:await slackRow.isVisible(),excluded:!await teamsRow.isVisible(),stored:(await read('channels')).map(r=>r.id)};
    assert.equal(rowData.actual.shown,true);assert.equal(rowData.actual.excluded,true);assert.ok([slack.id,teams.id].every(x=>rowData.actual.stored.includes(x)));
  });
  await goal('cockpit-notification-rule-grouping-reflects-active-state',ui+':372-393',
    'State grouping displays both rules in their persisted Active and Paused groups.',async rowData=>{
    await open();await id('notifications-rules-grouping-state').click();
    await rulesSection.screenshot({path:out+'/rule-state-grouping.png'});
    const txt=await rulesSection.innerText();
    rowData.actual={text:txt,active:(await current(first)).active,paused:(await current(second)).active};
    assert.equal(rowData.actual.active,true);assert.equal(rowData.actual.paused,false);
    assert.match(txt,/Active[\s\S]*Équipe 東京/);assert.match(txt,/Paused[\s\S]*Neighboring team/);
  });
  await goal('cockpit-notification-rule-cancel-keeps-server-state',ui+':809-827',
    'Cancelling an edited name leaves the original rule unchanged in HTTP and after a fresh Cockpit navigation.',async rowData=>{
    await open();await row(first.name).first().click();await id('notifications-rule-edit').click();
    await id('notifications-rule-name').fill('Unsaved synthetic replacement');await form.getByRole('button',{name:'Cancel',exact:true}).click();
    await form.waitFor({state:'hidden'});await open();await shot('rule-after-cancel');
    rowData.actual={http:await current(first),original:await row(first.name).first().isVisible(),replacement:await row('Unsaved synthetic replacement').first().isVisible()};
    assert.deepEqual(rowData.actual.http,first);assert.equal(rowData.actual.original,true);assert.equal(rowData.actual.replacement,false);
  });
  await goal('cockpit-notification-rule-create-links-selected-external-channel',ui+':789-805,895-923',
    'Creating a rule with the selected external destination stores that destination, not a neighboring channel or the personal inbox.',async rowData=>{
    await open();await id('notifications-rule-create').click();const label='Synthetic exact route';
    await id('notifications-rule-name').fill(label);await id('notifications-rule-target').click();await id('notifications-rule-target-'+teams.id).click();
    const response=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/v1/notifications/rules')&&r.request().method()==='POST');
    await form.locator('button[type=submit]').click();const received=await response;
    if(received.ok()) await row(label).first().waitFor();
    await shot('selected-rule-destination');
    const stored=(await read('rules')).find(x=>x.name===label);
    rowData.actual={status:received.status(),stored,expectedChannel:teams.channel_id};
    assert.equal(received.status(),201);assert.equal(stored?.target_channel_id,teams.channel_id);assert.equal(stored?.target_workspace_id,teams.workspace_id);
  });
  await goal('cockpit-notification-rule-pause-resume-keeps-route',ui+':527-564',
    'Pausing and resuming a rule changes its active state in place and keeps the rule identity and destination.',async rowData=>{
    await open();
    const toggle=async()=>{
      await row(first.name).first().click();
      const sheet=id('notifications-rule-sheet');await sheet.getByTestId('action-menu').click();
      const observed=page.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/v1/notifications/rules/'+first.id)&&r.request().method()==='PATCH');
      await id('notifications-rule-toggle').click();const res=await observed;
      if(res.ok()) await sheet.waitFor({state:'hidden'});
      return res.status();
    };
    const pauseStatus=await toggle(),paused=await current(first);await shot('rule-paused');
    const resumeStatus=await toggle(),resumed=await current(first);await shot('rule-resumed');
    rowData.actual={pauseStatus,resumeStatus,paused,resumed};
    assert.equal(pauseStatus,200);assert.equal(resumeStatus,200);
    assert.deepEqual(clean(paused),{...clean(first),active:false});assert.deepEqual(clean(resumed),clean(first));
  });
} catch(error) {report.setup_error=String(error.message).slice(0,1000);}
finally {
  if(browser) await browser.close();
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(x=>x.status==='failed')?'failed':report.attempts.length===6&&report.attempts.every(x=>x.status==='passed')?'passed':'inconclusive';
  writeFileSync(out+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
