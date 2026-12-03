import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdirSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import { PIN } from '../../release-pin.mjs';

const env = process.env;
const base = new URL(env.QA_BASE);
const receiver = new URL('/state', env.QA_STATE);
assert.equal(base.hostname, '127.0.0.1');
assert.equal(receiver.hostname, '127.0.0.1');
const out = process.argv[2];
const rateLimit = process.argv[3] === 'channel-rate';
const remove = process.argv[3] === 'channel-removal';
const severityBoundary = process.argv[3] === 'channel-severity';
const circuit = process.argv[3] === 'channel-circuit';
const ruleTest = process.argv[3] === 'rule-test';
const result = {
  id:ruleTest ? 'notification-admin-tests-working-slack-rule-end-to-end' : circuit ? 'notification-admin-keeps-failing-destination-suspended-through-restart' : severityBoundary ? 'notification-admin-enforce-displayed-channel-severity-floor' : remove ? 'notification-admin-removes-channel-without-restarting-delivery' : rateLimit ? 'notification-admin-limits-one-outbound-channel-burst' : 'notification-admin-pause-and-resume-one-outbound-channel',
  expected:ruleTest ? 'The documented rule-test route verifies dispatch to the same installed Slack destination as a real matching workflow failure.' : circuit ? 'Ten receiver rejections suspend one channel. Suspension survives Engine restart, keeps requests away from that destination, and clears after a successful retry once the interval expires.' : severityBoundary ? 'A channel shown as From Critical skips an Error notification, while the From Info control receives the same event.' : remove ? 'Removing a paused channel is refused while a rule still uses it, or the removed destination remains silent for subsequent events.' : rateLimit ? 'The limited destination receives the first notification, skips a second before refill and receives the next after refill. The control receives all three.' : 'Both Slack destinations receive the baseline event. Only the unaffected destination receives an event while the first channel is paused. After resuming it receives the next event once, without replaying the skipped one.',
  status:'inconclusive', http:[], phases:[],
};
let key, browser;
let stage = 'set up the Slack fixture';
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
async function api(path, {method='GET', body, expected=200, auth=key}={}) {
  const response = await fetch(new URL(path, base), {
    method, signal:AbortSignal.timeout(15000),
    headers:{...(auth && {authorization:'Bearer '+auth}), ...(body && {'content-type':'application/json'})},
    body:body && JSON.stringify(body),
  });
  const data = await response.json().catch(() => null);
  result.http.push({method, path:path.replace(/[a-f0-9-]{36}/g, ':id'), status:response.status, code:data?.code ?? null});
  assert.equal(response.status, expected, method+' '+path+' '+(data?.code ?? ''));
  return data;
}
async function receiverState() {
  const response = await fetch(receiver, {
    headers:{authorization:'Bearer '+env.QA_MODEL_KEY}, signal:AbortSignal.timeout(5000),
  });
  assert.equal(response.status, 200);
  return response.json();
}
async function setReceiverFault(channel, reject) {
  const response = await fetch(new URL('/delivery-fault',receiver), {
    method:'POST', signal:AbortSignal.timeout(5000),
    headers:{authorization:'Bearer '+env.QA_MODEL_KEY,'content-type':'application/json'},
    body:JSON.stringify({channel,reject}),
  });
  assert.equal(response.status,200);
}
async function received() {
  return (await receiverState()).messages;
}
async function waitFor(read, description) {
  const deadline = Date.now() + 25000;
  do {
    const result = await read();
    if (result) return result;
    await sleep(400);
  } while (Date.now() < deadline);
  throw new Error('Timed out reading ' + description);
}

async function openNotificationSettings() {
  const {chromium}=await import('playwright');
  browser = await chromium.launch({executablePath:'/usr/bin/chromium'});
  const page = await browser.newPage({locale:'en-US', viewport:{width:1440,height:960}});
  await page.goto(base.href);
  await page.getByTestId('auth-provider-api-key').click();
  const login = page.locator('input[name=api_key]');
  await login.fill(key);
  await Promise.all([page.waitForURL(/\/cockpit(?:[/?#]|$)/),login.locator('xpath=ancestor::form').locator('button[type=submit]').click()]);
  const skip = page.getByTestId('setup-skip');
  if (await skip.waitFor({timeout:3500}).then(()=>true).catch(()=>false)) await skip.click();
  await page.goto(base.origin+'/cockpit/settings?area=notifications');
  await page.getByRole('button',{name:'More options',exact:true}).click();
  return page;
}

const team = 'TQAHANDOFF';
const destinations = ['CQAOPERATORS', 'CQALOGISTICS'];
const channelUrl = '/v1/notifications/channels';
const deliveryUrl = '/v1/notifications/deliveries?limit=100';
try {
  const bootstrap = await api('/v1/bootstrap/complete', {method:'POST', body:{
    token:env.SUBKIT_BOOTSTRAP_KEY, admin_email:'notification-owner@example.test',
    tenant_name:'Synthetic Channel Routing QA', llm_provider:'mock', llm_api_key:'mock',
  }});
  key = bootstrap.api_key;
  const freshKey = async name => (await api('/v1/identity/api-keys', {
    method:'POST', expected:201, body:{owner_kind:'user', owner_id:bootstrap.user_id, name},
  })).plaintext_key;
  const separateKey = await freshKey('Independent notification readback');
  key = await freshKey('Notification operator');
  await api('/v1/settings/egress.mode', {method:'PUT', body:{value:'permissive'}});
  await api('/v1/settings/platform.slack.signing_secret', {method:'PUT', body:{value:env.QA_SLACK_SECRET, force:true}});
  assert.match(env.QA_CHAT_ENGINE_CONTAINER, /^[a-f0-9]{64}$/);
  execFileSync('docker', ['restart','--time','15',env.QA_CHAT_ENGINE_CONTAINER], {stdio:'ignore', timeout:25000});
  await waitFor(() => fetch(new URL('/ready', base), {signal:AbortSignal.timeout(2000)})
    .then(response => response.ok).catch(() => false), 'engine readiness');
  await api('/v1/chat/workspaces', {method:'POST', expected:201, body:{
    platform:'slack', workspace_id:team, installer_platform_user_id:'UQAFIRST', bot_token:env.QA_SLACK_BOT,
  }});

  stage = 'configure two independent Slack destinations';
  const channels = [];
  for (const destination of destinations) {
    const channel = await api(channelUrl, {method:'POST', expected:201, body:{
      workspace_id:team, channel_id:destination, platform:'slack',
      ...(rateLimit && destination === destinations[0] && {rate_limit_per_minute:1}),
      ...(severityBoundary && {default_severity:destination === destinations[0] ? 'critical' : 'info'}),
    }});
    const rule = await api('/v1/notifications/rules', {method:'POST', expected:201, body:{
      name:'Synthetic failure alert '+destination, event_pattern:'execution.failed', severity:'error',
      target_workspace_id:team, target_channel_id:destination,
    }});
    channels.push({id:channel.id, rule:rule.id, destination});
  }
  const workflow = await api('/v1/workflows', {method:'POST', expected:201, body:{
    name:'Synthetic notification channel failure', slug:'synthetic-notification-channel-failure',
    steps:[{kind:'transform', id:'fixture', language:'javascript', expression:"throw new Error('Synthetic channel failure');"}],
  }});
  const matching = items => items.filter(item => channels.some(channel => channel.rule === item.rule_id));
  const readStates = async () => {
    const listed = (await api(channelUrl, {auth:separateKey})).items;
    return channels.map(channel => listed.find(row => row.id === channel.id)?.active);
  };
  async function trigger(label, expectedStatuses, expectedDestinations) {
    stage = label;
    const before = new Set(matching((await api(deliveryUrl, {auth:separateKey})).items).map(item => item.id));
    const snapshot = await receiverState();
    const receiverOffset = snapshot.messages.length;
    const execution = await api('/v1/executions', {method:'POST', body:{
      source:'saved', workflow_id:workflow.id, input:{}, idempotency_key:'notification-channel-'+label,
    }});
    assert.equal(execution.status, 'failed');
    const phase = {label, execution:execution.execution_id};
    result.phases.push(phase);
    const rows = await waitFor(async () => {
      const current = matching((await api(deliveryUrl, {auth:separateKey})).items).filter(row => !before.has(row.id));
      return current.length >= channels.length && current;
    }, 'two delivery receipts for '+label);
    phase.deliveries = rows.map(row => ({rule:row.rule_id, event:row.event_type, status:row.status, severity:row.severity, reason:row.reason}));
    const after = await receiverState();
    phase.receiver = after.messages.slice(receiverOffset).map(message => ({channel:message.channel, receipt:message.ts}));
    if (circuit) {
      phase.attempts = after.requests.slice(snapshot.requests.length)
        .filter(request=>request.path==='/api/chat.postMessage')
        .map(request=>({channel:request.request.channel, accepted:request.response.ok, error:request.response.error??null}));
    }
    assert.equal(rows.length, channels.length);
    if (expectedStatuses) assert.deepEqual(channels.map(channel => rows.find(row => row.rule_id === channel.rule)?.status), expectedStatuses);
    if (expectedStatuses?.includes('skipped')) assert.equal(rows.find(row => row.status === 'skipped').reason, 'channel_inactive');
    if (expectedDestinations) assert.deepEqual(phase.receiver.map(row => row.channel).sort(), [...expectedDestinations].sort());
    return phase;
  }
  assert.deepEqual(await readStates(), [true,true]);
  if (ruleTest) {
    await trigger('real-matching-failure',['sent','sent'],destinations);
    stage = 'test the selected rule through its documented endpoint';
    const before = (await received()).length;
    const targetRule=channels[0].rule;
    const tested = await api('/v1/notifications/rules/'+targetRule+'/test',{method:'POST',body:{
      event_type:'execution.failed',workflow_id:workflow.id,
      workflow_slug:workflow.slug,severity:'error',payload:{synthetic:true},
    }});
    result.testOperation={selectedRule:targetRule,...tested};
    const selected = tested.outcomes.find(row=>row.rule_id===targetRule);
    assert.ok(selected,'The test must identify the selected rule');
    result.testReceiver=(await received()).slice(before).map(row=>({channel:row.channel,receipt:row.ts}));
    const targetReceived=result.testReceiver.some(row=>row.channel===destinations[0]);
    if (selected.status==='sent' && targetReceived) {
      result.status='passed';
    } else {
      assert.equal(selected.status,'skipped');
      assert.equal(selected.reason,'no_adapter');
      assert.equal(tested.delivered,0);
      assert.equal(result.testReceiver.length,0);
      result.status='failed';
      process.exitCode=1;
    }
  } else if (circuit) {
    const destination = destinations[0];
    const findChannel = async () => {
      const row = (await api(channelUrl,{auth:separateKey})).items.find(item=>item.id===channels[0].id);
      return {phase:row.circuit_state, failures:row.consecutive_failures, until:row.circuit_open_until};
    };
    await setReceiverFault(destination,true);
    for (let number=1; number<=10; number++) {
      const phase = await trigger('rejection-'+number,['failed','sent'],destinations.slice(1));
      assert.deepEqual(phase.attempts.filter(row=>row.channel===destination),
        [{channel:destination,accepted:false,error:'channel_not_found'}]);
    }
    result.opened = await findChannel();
    assert.equal(result.opened.phase,'open');
    assert.equal(result.opened.failures,10);
    assert.ok(Date.parse(result.opened.until)>Date.now());
    stage = 'restart Engine before the saved suspension expires';
    execFileSync('docker',['restart','--time','15',env.QA_CHAT_ENGINE_CONTAINER],{stdio:'ignore',timeout:25000});
    await waitFor(() => fetch(new URL('/ready',base),{signal:AbortSignal.timeout(2000)})
      .then(response=>response.ok).catch(()=>false),'engine readiness after interrupt');
    result.afterRestart = await findChannel();
    assert.deepEqual(result.afterRestart,result.opened);
    await setReceiverFault(destination,false);
    const suspended = await trigger('after-restart-while-suspended',['breaker_open','sent'],destinations.slice(1));
    assert.equal(suspended.attempts.filter(row=>row.channel===destination).length,0);
    await sleep(Math.max(0,Date.parse(result.opened.until)-Date.now())+1200);
    await trigger('after-retry-time',['sent','sent'],destinations);
    result.recovered = await findChannel();
    assert.deepEqual(result.recovered,{phase:'closed',failures:0,until:null});
    result.status='passed';
  } else if (severityBoundary) {
    stage = 'read the persisted Critical and Info thresholds in Cockpit';
    const listed = (await api(channelUrl,{auth:separateKey})).items;
    result.channelSeverities = channels.map(channel=>listed.find(row=>row.id===channel.id)?.default_severity);
    assert.deepEqual(result.channelSeverities, ['critical','info']);
    const page = await openNotificationSettings();
    const table = page.getByTestId('notifications-channels');
    const critical = table.getByRole('row').filter({hasText:destinations[0]}).getByText(/From Critical/i);
    const controlRow = table.getByRole('row').filter({hasText:destinations[1]}).getByText(/From Info/i);
    await critical.waitFor();
    await controlRow.waitFor();
    result.cockpit = {target:await critical.innerText(), control:await controlRow.innerText()};
    await table.screenshot({path:join(out,'cockpit-channel-severity.png'),animations:'disabled',mask:[table.locator('input')],maskColor:'#4b5563'});
    const phase = await trigger('error-below-critical', null, null);
    assert.equal(phase.deliveries.find(row=>row.rule===channels[1].rule)?.status,'sent');
    assert.ok(phase.deliveries.every(row=>row.severity==='error'));
    assert.equal(phase.receiver.filter(row=>row.channel===destinations[1]).length,1);
    const belowFloor = phase.receiver.filter(row=>row.channel===destinations[0]);
    if (belowFloor.length) {
      assert.equal(belowFloor.length,1);
      assert.equal(phase.deliveries.find(row=>row.rule===channels[0].rule)?.status,'sent');
      result.status='failed';
      process.exitCode=1;
    } else {
      result.status='passed';
    }
  } else if (remove) {
    await trigger('before-pause', ['sent','sent'], destinations);
    stage = 'verify the paused destination is silent and Cockpit blocks removal';
    const target = channels[0];
    await api(channelUrl+'/'+target.id, {method:'PATCH', body:{active:false}});
    assert.deepEqual(await readStates(), [false,true]);
    await trigger('while-paused', ['skipped','sent'], destinations.slice(1));
    stage = 'verify Cockpit refuses removal while still in use';
    const page = await openNotificationSettings();
    await page.getByTestId('notifications-channels').getByRole('cell',{name:target.destination,exact:true}).click();
    const sheet = page.getByTestId('notifications-channel-sheet');
    const deletion = sheet.getByTestId('notifications-channel-delete');
    await deletion.waitFor();
    await deletion.locator('..').hover();
    const reason = page.getByText('Still used by 1 rule',{exact:true}).first();
    await reason.waitFor({timeout:5000});
    result.cockpit = {removeDisabled:await deletion.isDisabled(), referencedRuleVisible:await reason.isVisible()};
    assert.ok(result.cockpit.removeDisabled && result.cockpit.referencedRuleVisible);
    await page.screenshot({path:join(out,'cockpit-removal-disabled.png'),animations:'disabled',mask:[page.locator('input')]});

    stage = 'delete the same channel through the verified Linux CLI';
    const cli=env.QA_CHANNEL_CLI;
    const cliHome=join(out,'../private-cli-home-'+target.id);
    mkdirSync(cliHome,{mode:0o700});
    const cliEnv={...env,HOME:cliHome,SUBKIT_ENGINE_URL:base.origin,SUBKIT_API_KEY:key,NO_UPDATE_CHECK:'1',NO_COLOR:'1'};
    const cliVersion=execFileSync(cli,['--version'],{encoding:'utf8',env:cliEnv,timeout:15000}).trim();
    assert.equal(cliVersion,PIN.version);
    try {
      const stdout=execFileSync(cli,['notifications','channels','delete',target.id],{
        encoding:'utf8',env:cliEnv,stdio:['ignore','pipe','pipe'],timeout:15000,
      }).trim();
      result.cli={version:cliVersion,exit:0,stdout};
    } catch (error) {
      result.cli={version:cliVersion,exit:error.status};
    } finally {
      const {rmSync}=await import('node:fs');
      rmSync(cliHome,{recursive:true,force:true});
    }
    const afterDelete=(await api(channelUrl,{auth:separateKey})).items.find(row=>row.channel_id===target.destination);
    result.afterDelete=afterDelete ? {id:afterDelete.id,active:afterDelete.active} : null;
    const remaining=(await api('/v1/notifications/rules',{auth:separateKey})).items.find(row=>row.id===target.rule);
    result.ruleStillTargetsChannel=remaining?.active===true && remaining.target_channel_id===target.destination;
    const phase=await trigger('after-removal-attempt', null, null);
    const afterEvent=(await api(channelUrl,{auth:separateKey})).items.find(row=>row.channel_id===target.destination);
    result.afterEvent=afterEvent ? {id:afterEvent.id,active:afterEvent.active} : null;
    const leaked=phase.receiver.some(row=>row.channel===target.destination);
    const control=phase.receiver.filter(row=>row.channel===destinations[1]).length===1;
    assert.ok(control);
    if (leaked) {
      assert.equal(result.cli.exit,0);
      assert.equal(result.cli.stdout,'deleted');
      assert.equal(result.afterDelete,null);
      assert.equal(result.ruleStillTargetsChannel,true);
      assert.ok(result.afterEvent?.active && result.afterEvent.id!==target.id);
      result.status='failed';
      process.exitCode=1;
    } else {
      result.status='passed';
    }
  } else if (rateLimit) {
    await trigger('first-of-burst', ['sent','sent'], destinations);
    const refillAt = Date.now() + 61000;
    await trigger('second-before-refill', ['rate_limited','sent'], destinations.slice(1));
    const limited = result.phases.at(-1).deliveries.find(row => row.status === 'rate_limited');
    assert.match(limited.reason, /^retry_after_ms=[1-9][0-9]*$/);
    await sleep(Math.max(0, refillAt - Date.now()));
    await trigger('after-refill', ['sent','sent'], destinations);
  } else {
    await trigger('before-pause', ['sent','sent'], destinations);
    stage = 'pause one channel and reopen settings independently';
    await api(channelUrl+'/'+channels[0].id, {method:'PATCH', body:{active:false}});
    result.paused = await readStates();
    assert.deepEqual(result.paused, [false,true]);
    await trigger('while-paused', ['skipped','sent'], destinations.slice(1));
    stage = 'resume one channel and reopen settings independently';
    await api(channelUrl+'/'+channels[0].id, {method:'PATCH', body:{active:true}});
    result.resumed = await readStates();
    assert.deepEqual(result.resumed, [true,true]);
    await trigger('after-resume', ['sent','sent'], destinations);
  }
  if (!remove && !severityBoundary && !circuit && !ruleTest) {
    assert.equal((await received()).length, 5);
    result.status = 'passed';
  }
} catch (error) {
  result.stage = stage;
  result.diagnostic = String(error.message).replace(/https?:\/\/[^\s]+/g, '<local-url>').slice(0, 1200);
  process.exitCode = 1;
} finally {
  await browser?.close();
  writeFileSync(join(out,'result.json'), JSON.stringify(result,null,2)+'\n');
}
