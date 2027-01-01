import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { writeFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { subjectEngineVersion } from '../subject-version.mjs';

const env = process.env;
const report = {
  release: env.QA_RELEASE_TAG, engine_binary_sha256: env.QA_FIRST_ENGINE_SHA,
  cli_binary_sha256: env.QA_FIRST_CLI_SHA, machine_sha256: env.QA_FIRST_MACHINE_SHA,
  http: [], provider: [], receiver: [], status: 'incomplete',
};
let key;
const get = async path => ensure(await call(path), 200, path);
async function call(path, { method = 'GET', body, credential = key } = {}) {
  const headers = { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
    ...(credential ? { Authorization: 'Bearer ' + credential } : {}) };
  const options = { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) };
  const response = await fetch(env.QA_BASE + path, { ...options, signal: AbortSignal.timeout(25000) });
  report.http.push({ method, path, status: response.status });
  return { status: response.status, data: await response.json().catch(() => null) };
}
function ensure(result, status, context) {
  assert.equal(result.status, status, context + ' [' + (result.data?.code ?? 'no code') + ']');
  return result.data;
}
async function signIn(browser) {
  const context = await browser.newContext({ locale: 'en-US', timezoneId: 'UTC',
    viewport: { width: 1720, height: 1000 }, serviceWorkers: 'block' });
  await context.route('**/*', route => [env.QA_BASE, origin].includes(new URL(route.request().url()).origin)
    ? route.continue() : route.abort());
  const page = await context.newPage();
  await page.goto(env.QA_BASE);
  await page.getByTestId('auth-provider-api-key').click();
  const input = page.locator('input[name=api_key]');
  await input.fill(key);
  await Promise.all([
    page.waitForURL(/\/cockpit(?:[/?#]|$)/),
    input.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  const skip = page.getByTestId('setup-skip');
  const nav = page.getByTestId('nav-settings');
  await skip.or(nav).first().waitFor();
  if (await skip.isVisible()) await skip.click();
  await nav.waitFor();
  return page;
}
const output = env.QA_FIRST_OUTPUT;
const hash = value => createHash('sha256').update(value).digest('base64url');
const nonce = () => randomBytes(24).toString('hex');
const pending = new Map();
const codes = new Map();
const clientSecret = nonce();
let origin;
const scope = 'https://www.googleapis.com/auth/calendar.events';
const access = nonce();
const read = env.QA_CALENDAR_READ === '1';
const series = env.QA_CALENDAR_SERIES === '1';
const reschedule = env.QA_CALENDAR_RESCHEDULE === '1';
assert([read,series,reschedule].filter(Boolean).length<=1, 'select one calendar goal per run');
const target = 'dispatch-team';
const sibling = 'warehouse-team';
const event = {
  summary: 'Dispatch handoff – Gate 3',
  description: 'Synthetic shift handoff for route 204',
  location: 'Gate 3',
  start: {dateTime:'2026-11-26T09:30:00+01:00',timeZone:'Europe/Berlin'},
  end: {dateTime:'2026-11-26T10:15:00+01:00',timeZone:'Europe/Berlin'},
};
const calendars = new Map([[target,[]],[sibling,[{id:'warehouse-existing',summary:'Warehouse shift'}]]]);
const window = {timeMin:'2026-11-26T08:00:00+01:00',timeMax:'2026-11-26T12:00:00+01:00'};
const mark = 'Dispatch handoff – ';
const makeEvent = (id, summary, start, end, location) => ({id,summary,location,
  start:{dateTime:'2026-11-26T'+start+':00+01:00',timeZone:'Europe/Berlin'},
  end:{dateTime:'2026-11-26T'+end+':00+01:00',timeZone:'Europe/Berlin'}});
if (read) {
  calendars.set(target,[
    makeEvent('edge-lower',mark+'Prior shift','07:00','08:00','Gate 0'),
    makeEvent('handoff-east',mark+'East','08:10','08:40','Gate 1'),
    makeEvent('rehearsal','Dispatch handoff rehearsal – East','08:50','09:20','Training room'),
    makeEvent('handoff-west',mark+'West','10:45','11:15','Gate 4'),
    makeEvent('edge-upper',mark+'Next shift','12:00','12:30','Gate 9'),
  ]);
  calendars.set(sibling,[makeEvent('different-calendar',mark+'East','08:10','08:40','Warehouse')]);
}
const seriesId = 'weekday-briefing';
const seriesWindow = {timeMin:'2026-11-26T00:00:00+01:00',timeMax:'2026-11-29T00:00:00+01:00'};
const seriesEvents = [
  {id:'regular-26',recurringEventId:seriesId,status:'confirmed',summary:'Dispatch briefing',
    originalStartTime:{dateTime:'2026-11-26T09:00:00+01:00'},
    start:{dateTime:'2026-11-26T09:00:00+01:00',timeZone:'Europe/Berlin'},location:'Gate 3'},
  {id:'moved-27',recurringEventId:seriesId,status:'confirmed',summary:'Dispatch briefing',
    originalStartTime:{dateTime:'2026-11-27T09:00:00+01:00'},
    start:{dateTime:'2026-11-27T11:15:00+01:00',timeZone:'Europe/Berlin'},location:'Gate 5'},
  {id:'cancelled-28',recurringEventId:seriesId,status:'cancelled',
    originalStartTime:{dateTime:'2026-11-28T09:00:00+01:00'}},
];
if (series) {
  calendars.set(target,seriesEvents);
  calendars.set(sibling,[{...seriesEvents[1],id:'warehouse-27',location:'Warehouse'}]);
}
const selectedEvent = 'dispatch-route-204';
const newSlot = {
  start:{dateTime:'2026-11-26T13:45:00+01:00',timeZone:'Europe/Berlin'},
  end:{dateTime:'2026-11-26T14:30:00+01:00',timeZone:'Europe/Berlin'},
};
if (reschedule) {
  calendars.set(target,[{id:selectedEvent,...event,status:'confirmed'},
    {id:'dispatch-route-205',...event,description:'Neighboring work for route 205',status:'confirmed'}]);
  calendars.set(sibling,[{id:selectedEvent,...event,description:'Warehouse counterpart',status:'confirmed'}]);
}
const provider = createServer(async (req, res) => {
  try {
    const url = new URL(req.url, origin);
    const callback = env.QA_BASE + '/v1/oauth/callback';
    const json = (status, data) => res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
    if (url.pathname === '/.well-known/openid-configuration') return json(200, {
      issuer: origin, authorization_endpoint: origin + '/authorize', token_endpoint: origin + '/token',
      response_types_supported: ['code'], token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'],
      code_challenge_methods_supported: ['S256'],
    });
    if (url.pathname === '/robots.txt') return res.writeHead(200).end('User-agent: *\nAllow: /\n');
    if (url.pathname === '/authorize' && req.method === 'GET') {
      assert.equal(url.searchParams.get('redirect_uri'), callback);
      assert.equal(url.searchParams.get('response_type'), 'code');
      assert.equal(url.searchParams.get('scope'), scope);
      const request = nonce();
      pending.set(request, url.searchParams);
      report.provider.push({ action: 'consent_shown', client: url.searchParams.get('client_id') });
      return res.writeHead(200, { 'Content-Type': 'text/html' }).end(
        '<h1>Synthetic provider consent</h1><form method="post" action="/decision?request=' + request +
        '"><button name="decision" value="allow">Allow</button><button name="decision" value="deny">Deny</button></form>');
    }
    if (url.pathname === '/qa-readback' && req.method === 'GET')
      return json(200, Object.fromEntries(calendars));
    const calendarResource = url.pathname.match(/^\/calendar\/v3\/calendars\/([^/]+)\/events$/);
    const instances = url.pathname.match(/^\/calendar\/v3\/calendars\/([^/]+)\/events\/([^/]+)\/instances$/);
    if (series && instances && req.method === 'GET') {
      const [,calendar,recurringEvent] = instances;
      const authenticated = req.headers.authorization === 'Bearer ' + access;
      if (!authenticated) return json(401,{error:'fixture_missing_calendar_authorization'});
      if (!calendars.has(calendar)) return json(404,{error:'fixture_unknown_calendar'});
      const query = Object.fromEntries(url.searchParams);
      const items = calendars.get(calendar).filter(item => {
        const start = Date.parse((item.start ?? item.originalStartTime).dateTime);
        return item.recurringEventId===recurringEvent && start>=Date.parse(query.timeMin) &&
          start<Date.parse(query.timeMax) && (item.status!=='cancelled' || query.showDeleted==='true');
      });
      report.receiver.push({method:req.method,calendar,recurringEvent,authenticated,query,ids:items.map(x=>x.id)});
      return json(200,{items});
    }
    if (read && calendarResource && req.method === 'GET') {
      const calendar = calendarResource[1];
      const authenticated = req.headers.authorization === 'Bearer ' + access;
      const query = Object.fromEntries(url.searchParams);
      if (!authenticated) return json(401,{error:'fixture_missing_calendar_authorization'});
      if (!calendars.has(calendar)) return json(404,{error:'fixture_unknown_calendar'});
      const eligible = calendars.get(calendar).filter(item =>
        Date.parse(item.end.dateTime) > Date.parse(query.timeMin) &&
        Date.parse(item.start.dateTime) < Date.parse(query.timeMax));
      const offset = query.pageToken === 'page-two' ? 2 : 0;
      const items = eligible.slice(offset,offset+2);
      report.receiver.push({method:req.method,calendar,authenticated,query,ids:items.map(x=>x.id)});
      return json(200,{items,...(offset+2<eligible.length?{nextPageToken:'page-two'}:{})});
    }
    const eventResource = url.pathname.match(/^\/calendar\/v3\/calendars\/([^/]+)\/events\/([^/]+)$/);
    if (reschedule && eventResource && req.method === 'PATCH') {
      const [,calendar,eventId]=eventResource;
      const authorized=req.headers.authorization==='Bearer '+access;
      const chunks=[];
      for await (const chunk of req) chunks.push(chunk);
      const body=JSON.parse(Buffer.concat(chunks).toString());
      report.receiver.push({method:req.method,calendar,eventId,authorized,body});
      if (!authorized) return json(401,{error:'fixture_missing_calendar_authorization'});
      const items=calendars.get(calendar);
      const index=items?.findIndex(item=>item.id===eventId)??-1;
      if (index<0) return json(404,{error:'fixture_unknown_event'});
      items[index]={...items[index],...body};
      return json(200,items[index]);
    }
    if (req.method !== 'POST') return json(404, { error: 'unknown_fixture_path' });
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const bytes = Buffer.concat(chunks);
    const form = new URLSearchParams(bytes.toString());
    if (url.pathname === '/decision') {
      const request = url.searchParams.get('request');
      const authorization = pending.get(request);
      assert(authorization);
      pending.delete(request);
      const destination = new URL(callback);
      destination.searchParams.set('state', authorization.get('state'));
      const decision = form.get('decision');
      report.provider.push({ action: decision, client: authorization.get('client_id') });
      if (decision === 'allow') {
        const code = nonce();
        codes.set(code, authorization);
        destination.searchParams.set('code', code);
      } else {
        assert.equal(decision, 'deny');
        destination.searchParams.set('error', 'access_denied');
      }
      return res.writeHead(303, { Location: destination.href }).end();
    }
    if (url.pathname === '/token') {
      const code = form.get('code');
      const authorization = codes.get(code);
      assert(authorization);
      codes.delete(code);
      const client = authorization.get('client_id');
      assert.equal(form.get('redirect_uri'), callback);
      assert.equal(form.get('grant_type'), 'authorization_code');
      assert.equal(hash(form.get('code_verifier')), authorization.get('code_challenge'));
      assert(form.get('client_secret') === clientSecret && form.get('client_id') === client ||
        req.headers.authorization === 'Basic ' + Buffer.from(client + ':' + clientSecret).toString('base64'));
      report.provider.push({ action: 'token_exchange', client, status: 200, pkce: 'verified' });
      return json(200, { access_token: access, token_type: 'Bearer', expires_in: 3600, scope });
    }
    const destination = url.pathname.match(/^\/calendar\/v3\/calendars\/([^/]+)\/events$/);
    if (destination) {
      const calendar = destination[1];
      const authorized = req.headers.authorization === 'Bearer ' + access;
      const body = JSON.parse(bytes);
      report.receiver.push({method:req.method,calendar,authorized,body});
      if (!authorized) return json(401,{error:'fixture_missing_calendar_authorization'});
      if (!calendars.has(calendar)) return json(404,{error:'fixture_unknown_calendar'});
      const saved = {...body, id:'synthetic-event-' + (calendars.get(calendar).length+1), status:'confirmed'};
      calendars.get(calendar).push(saved);
      return json(200, saved);
    }
    return res.writeHead(404).end();
  } catch {
    report.provider.push({ action: 'fixture_request_rejected', route: req.url.split('?')[0] });
    return res.writeHead(400).end();
  }
});
async function snapshot() {
  const response = await fetch(origin + '/qa-readback');
  assert.equal(response.status, 200);
  return response.json();
}
const shot = (page,name) => page.screenshot({path:output+'/'+name+'.png',
  mask:[page.getByText(/@example\.test/).filter({visible:true})]});
let browser;
try {
  await new Promise(resolve => provider.listen(0,'127.0.0.1',resolve));
  origin = 'http://127.0.0.1:' + provider.address().port;
  assert.equal((await get('/health')).version,subjectEngineVersion(env));
  const boot = ensure(await call('/v1/bootstrap/complete',{method:'POST',body:{
    token:env.QA_FIRST_BOOTSTRAP,admin_email:'dispatch-operator@example.test',
    tenant_name:'Synthetic dispatch calendar',llm_provider:'mock',llm_api_key:'mock',
  }}),200,'bootstrap');
  key = boot.api_key;
  ensure(await call('/v1/settings/egress.mode',{method:'PUT',body:{value:'permissive'}}),200,'documented self-hosted loopback');
  report.stage = 'configure_built_in_template';
  const connector = ensure(await call('/v1/connectors/from-template/google-calendar',{method:'POST',body:{
    name:'Dispatch calendar',environment:'dev',ingest_now:false,
  }}),201,'install released Google Calendar template');
  report.connector = {id:connector.id,slug:connector.slug,template:connector.template_slug};
  assert.equal(connector.template_slug,'google-calendar');
  const connectorPath = '/v1/connectors/'+connector.id;
  const oauth = {issuer_url:origin,authorization_endpoint:origin+'/authorize',token_endpoint:origin+'/token',
    client_id:'synthetic-dispatch',client_secret:clientSecret,scope,use_pkce:true};
  ensure(await call(connectorPath,{method:'PATCH',body:{base_url:origin+'/calendar/v3',
    config:{...connector.config,oauth:{...connector.config?.oauth,...oauth}}}}),200,'fixture endpoint configuration');
  const saved = await get(connectorPath);
  assert(saved.base_url === origin+'/calendar/v3' && saved.template_slug === 'google-calendar');
  for (const field of ['issuer_url','authorization_endpoint','token_endpoint']) {
    assert.equal(saved.config.oauth[field],oauth[field],'fixture endpoint must be saved before sign-in');
  }
  key = ensure(await call('/v1/identity/api-keys',{method:'POST',body:{
    owner_kind:'user',owner_id:boot.user_id,name:'Synthetic dispatch browser',
  }}),201,'browser key').plaintext_key;
  const {chromium} = await import(pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href);
  browser = await chromium.launch({executablePath:'/usr/bin/chromium'});
  const page = await signIn(browser);
  report.stage = 'provider_consent';
  await page.goto(env.QA_BASE+'/cockpit/connectors/'+connector.id);
  await page.getByRole('button',{name:/^(Sign in|Sign in again|Connect account)$/}).first().click();
  await page.getByRole('heading',{name:'Synthetic provider consent'}).waitFor();
  await page.getByRole('button',{name:'Allow',exact:true}).click();
  await page.waitForURL(url=>url.origin===env.QA_BASE && url.pathname.endsWith(connector.id));
  assert.equal((await get(connectorPath+'/credential'))?.mode,'oauth2','OAuth credential present');
  report.stage = 'workflow_authoring';
  const definition = reschedule ? {
    name:'Reschedule the selected dispatch handoff',slug:'reschedule-dispatch-handoff',
    description:'Move only the selected existing handoff to the approved replacement slot.',
    steps:[{id:'move-handoff',kind:'request',connector_id:connector.id,
      path:'/calendars/'+target+'/events/'+selectedEvent,method:'PATCH',side_effects:'write',
      headers:{'Content-Type':'application/json'},body:newSlot,max_retries:0,
      boundary:{variables:{},max_body_bytes:512,max_calls:1}}],
  } : series ? {
    name:'Resolve actual dispatch briefing occurrences',slug:'dispatch-briefing-occurrences',
    description:'Read the selected recurring briefing, follow moved instances, and omit cancellations.',
    steps:[
      {id:'instances',kind:'request',connector_id:connector.id,path:'/calendars/'+target+'/events/'+seriesId+'/instances',
        method:'GET',query:{...seriesWindow,showDeleted:'true'},boundary:{variables:{},max_body_bytes:0,max_calls:1}},
      {id:'briefing-plan',kind:'transform',language:'javascript',expression:
        'const rows=input.scope.instances.data.items.filter(item=>item.status!=="cancelled");' +
        'return {result_markdown:["## Dispatch briefings, Europe/Berlin",...rows.map(item=>' +
        '"- "+item.start.dateTime.slice(0,10)+" "+item.start.dateTime.slice(11,16)+" | "+item.location+" | "+item.id)].join("\\n")};'},
    ],
  } : read ? {
    name:'Dispatch handoff shift list',slug:'dispatch-handoff-shift-list',
    description:'Read the complete handoff window and display only actual dispatch handoffs.',
    steps:[
      {id:'list-events',kind:'request',connector_id:connector.id,path:'/calendars/'+target+'/events',
        method:'GET',query:{...window,orderBy:'startTime',singleEvents:'true',maxResults:2},
        pagination:{strategy:'cursor',cursor_request_param:'pageToken',cursor_response_path:'nextPageToken',
          items_path:'items',max_pages:3},
        boundary:{variables:{},max_body_bytes:0,max_calls:3}},
      {id:'shift-list',kind:'transform',language:'javascript',expression:
        'const events=input.scope["list-events"].data;' +
        'const local=value=>value.dateTime.slice(11,16);' +
        'const rows=events.filter(item=>item.summary.startsWith("Dispatch handoff – "));' +
        'return {result_markdown:["## Dispatch handoff, 08:00–12:00 Europe/Berlin", ...rows.map(item=>' +
        '"- "+local(item.start)+"–"+local(item.end)+" | "+item.summary+" | "+item.location+" | "+item.id)].join("\\n")};'},
    ],
  } : {name:'Book dispatch handoff',slug:'book-dispatch-handoff',
    description:'Book the approved dispatch slot in the dispatch team calendar.',
    steps:[{id:'book-handoff',kind:'request',connector_id:connector.id,path:'/calendars/'+target+'/events',
      method:'POST',side_effects:'write',headers:{'Content-Type':'application/json'},body:event,
      boundary:{variables:{},max_body_bytes:2048,max_calls:1}}]};
  const draft = ensure(await call('/v1/workflows/drafts',{method:'POST',body:{definition}}),201,'author dispatch workflow');
  const path = '/v1/workflows/'+draft.workflow_id;
  report.workflow={id:draft.workflow_id,version:draft.version_id,definition};
  report.before=await snapshot();
  const preview = await get(path+'/versions/'+draft.version_id+'/authority-preview?environment=dev');
  report.review={eligible:preview.eligible_for_repeated_runs,issues:preview.manifest?.issues,digest:preview.digest};
  report.stage='cockpit_approval';
  await page.goto(env.QA_BASE+'/cockpit/workflows/'+draft.workflow_id+'#workflow-automation');
  await page.getByTestId('workflow-automation').getByRole('button',{name:/approve/i}).first().click();
  const confirm=page.getByTestId('authority-grant-confirm').filter({visible:true}).first();
  await confirm.waitFor();
  await shot(page,'approval');
  const [approval] = await Promise.all([page.waitForResponse(r=>r.request().method()==='POST'&&
    new URL(r.url()).pathname===path+'/execution-authorities'),confirm.click()]);
  report.review.http=approval.status();
  assert.equal(approval.status(),201);
  const authority=await approval.json();
  assert.equal((await get(path)).current_version_id,draft.version_id);
  assert.deepEqual(await snapshot(),report.before,'no calendar writes at approval');
  report.stage='approved_execution';
  const execution=ensure(await call('/v1/executions',{method:'POST',body:{
    source:'saved',workflow_id:draft.workflow_id,input:{},execution_authority_id:authority.id,
  }}),200,'start approved dispatch workflow');
  for (let i=0;i<65;i++) {
    const run=await get('/v1/executions/'+execution.execution_id);
    report.execution={id:execution.execution_id,state:run.status,version:run.workflow_version_id,
      authority:run.execution_authority_id,error_code:run.error?.code??null};
    if (read || series) report.result_markdown=run.result_markdown;
    if (['succeeded','failed','aborted','timed_out'].includes(run.status)) break;
    await pause(350);
  }
  report.after=await snapshot();
  report.expected={calendar:target,event,start_utc:'2026-11-26T08:30:00.000Z',end_utc:'2026-11-26T09:15:00.000Z'};
  assert.equal(report.execution.state,'succeeded');
  assert.equal(report.execution.version,draft.version_id);
  assert.equal(report.execution.authority,authority.id);
  if (reschedule) {
    report.expected={calendar:target,event_id:selectedEvent,new_slot:newSlot};
    assert.deepEqual(report.receiver,[{method:'PATCH',calendar:target,eventId:selectedEvent,authorized:true,body:newSlot}]);
    const expectedState=structuredClone(report.before);
    expectedState[target][0]={...expectedState[target][0],...newSlot};
    assert.deepEqual(report.after,expectedState);
    const entry=report.after[target][0];
    const local=new Intl.DateTimeFormat('en-GB',{timeZone:entry.start.timeZone,
      hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
    report.local_readback={zone:entry.start.timeZone,start:local.format(new Date(entry.start.dateTime)),
      end:local.format(new Date(entry.end.dateTime))};
    assert.deepEqual(report.local_readback,{zone:'Europe/Berlin',start:'13:45',end:'14:30'});
    await page.goto(env.QA_BASE+'/cockpit/runs/'+execution.execution_id);
    await page.getByTestId('run-detail').waitFor().catch(()=>page.getByText('Reschedule the selected dispatch handoff',{exact:true}).first().waitFor());
    await shot(page,'reschedule-run');
  } else if (series) {
    assert.deepEqual(report.after,report.before,'series and neighboring calendar unchanged');
    assert.deepEqual(report.receiver,[{method:'GET',calendar:target,recurringEvent:seriesId,authenticated:true,
      query:{...seriesWindow,showDeleted:'true'},ids:['regular-26','moved-27','cancelled-28']}]);
    report.expected={calendar:target,series:seriesId,markdown:'## Dispatch briefings, Europe/Berlin\n'+
      '- 2026-11-26 09:00 | Gate 3 | regular-26\n- 2026-11-27 11:15 | Gate 5 | moved-27'};
    assert.equal(report.result_markdown,report.expected.markdown);
    await page.goto(env.QA_BASE+'/cockpit/runs/'+execution.execution_id);
    await page.reload();
    const panel=page.getByTestId('run-detail-result');
    await panel.getByText(/moved-27/).waitFor();
    report.visible_series_plan=await panel.innerText();
    assert.match(report.visible_series_plan,/2026-11-27 11:15/);
    assert.doesNotMatch(report.visible_series_plan,/2026-11-27 09:00|cancelled-28|Warehouse/);
    await panel.scrollIntoViewIfNeeded();
    await shot(page,'series-plan');
  } else if (read) {
    assert.deepEqual(report.after,report.before,'calendar contents remain read-only');
    assert.deepEqual(report.receiver.map(row=>[row.method,row.calendar,row.authenticated,row.query.pageToken??null,row.ids]),[
      ['GET',target,true,null,['handoff-east','rehearsal']],
      ['GET',target,true,'page-two',['handoff-west']],
    ]);
    for (const pageReceipt of report.receiver) {
      assert.equal(pageReceipt.query.timeMin,window.timeMin);
      assert.equal(pageReceipt.query.timeMax,window.timeMax);
    }
    report.expected={calendar:target,window,
      markdown:'## Dispatch handoff, 08:00–12:00 Europe/Berlin\n'+
      '- 08:10–08:40 | Dispatch handoff – East | Gate 1 | handoff-east\n'+
      '- 10:45–11:15 | Dispatch handoff – West | Gate 4 | handoff-west'};
    assert.equal(report.result_markdown,report.expected.markdown);
    await page.goto(env.QA_BASE+'/cockpit/runs/'+execution.execution_id);
    await page.reload();
    const panel=page.getByTestId('run-detail-result');
    await panel.getByText(/handoff-west/).waitFor();
    report.visible_shift_list=await panel.innerText();
    assert.match(report.visible_shift_list,/handoff-east/);
    assert.doesNotMatch(report.visible_shift_list,/rehearsal|Warehouse|edge-lower|edge-upper/);
    await panel.scrollIntoViewIfNeeded();
    await shot(page,'shift-list');
  } else {
    assert.deepEqual(report.after[sibling],report.before[sibling]);
    assert.equal(report.before[target].length,0);
    assert.equal(report.after[target].length,1);
    assert.deepEqual(report.receiver,[{method:'POST',calendar:target,authorized:true,body:event}]);
    const stored=report.after[target][0];
    assert.deepEqual(stored,{...event,id:'synthetic-event-1',status:'confirmed'});
    assert.equal(new Date(stored.start.dateTime).toISOString(),report.expected.start_utc);
    assert.equal(new Date(stored.end.dateTime).toISOString(),report.expected.end_utc);
    const localTime = new Intl.DateTimeFormat('en-GB',{
      timeZone:stored.start.timeZone,hour:'2-digit',minute:'2-digit',hourCycle:'h23',
    });
    report.local_readback = {zone:stored.start.timeZone,start:localTime.format(new Date(stored.start.dateTime)),
      end:localTime.format(new Date(stored.end.dateTime))};
    assert.deepEqual(report.local_readback,{zone:'Europe/Berlin',start:'09:30',end:'10:15'});
    await shot(page,'approved-workflow');
  }
  report.status='passed';
} catch (error) {
  report.blocker=String(error.message).split('\n')[0].replace(/(?:https?:\/\/[^\s]+|[a-f0-9]{24,})/g,'[omitted]').slice(0,400);
  process.exitCode=1;
} finally {
  await browser?.close();
  provider.closeAllConnections();
  await new Promise(resolve=>provider.close(resolve));
  writeFileSync(output+'/result.json',JSON.stringify(report,null,2)+'\n');
}
