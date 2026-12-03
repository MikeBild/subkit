import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {setTimeout as delay} from 'node:timers/promises';
const {chromium}=await import(process.env.QA_PLAYWRIGHT_MODULE??'playwright');
const base=new URL(process.env.QA_BASE);
assert.equal(base.hostname,'127.0.0.1');
const pause='/v1/identity/me/notification-pause';
const report={release:process.env.QA_RELEASE_TAG,status:'blocked',phases:{},http:[],audit:[]};
const save=()=>writeFileSync('evidence/observations.json',JSON.stringify(report,null,2)+'\n');
const short=path=>path.replace(/[a-f0-9-]{36}/g,'<id>');
async function api(method,path,key,body,expected=200){
  const response=await fetch(new URL(path,base),{method,headers:{'content-type':'application/json',...(key?{authorization:'Bearer '+key}:{})},
    body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(12000)});
  const value=await response.json().catch(()=>null);
  if(method!=='GET'||response.status!==expected)report.http.push({method,path:short(path),status:response.status,code:value?.code??null});
  assert.equal(response.status,expected,method+' '+short(path)+' '+value?.code);
  return value;
}
async function until(read,message,limit=12000){
  const deadline=Date.now()+limit;
  do {
    const result=await read();
    if(result)return result;
    await delay(350);
  } while(Date.now()<deadline);
  throw Error(message);
}
const boot=await api('POST','/v1/bootstrap/complete',null,{token:readFileSync('bootstrap-token','utf8'),
  admin_email:'qa-author@example.test',tenant_name:'Synthetic notification fixture',llm_provider:'mock',llm_api_key:'mock'});
async function member(name){
  const invited=await api('POST','/v1/identity/users',boot.api_key,{email:name+'@example.test',display_name:name,role:'member',invite:{}},201);
  const {api_key:key}=await api('POST','/v1/identity/invites/redeem',null,{token:invited.invite.plaintext_token});
  const identity=await api('GET','/v1/identity/whoami',key);
  assert.equal(identity.role_name,'member');
  await api('PUT','/v1/identity/me/setup',key,{notifications:{mode:'immediately'},critical_breakthrough:false});
  return {key,id:identity.id};
}
const person=await member('Reviewer');
const coworker=await member('Coworker');
const adminKey=(await api('POST','/v1/identity/api-keys',boot.api_key,{owner_kind:'user',owner_id:boot.user_id,name:'QA author',
  expires_at:new Date(Date.now()+1200000).toISOString()},201)).plaintext_key;
await api('PUT','/v1/workspace/approval-policy',adminKey,{workflow_approvals:'pair'});
const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM_EXECUTABLE??'/usr/bin/chromium'});
const streams=[];
async function login(key,observeStream=false){
  const page=await browser.newPage({locale:'en-US',viewport:{width:1440,height:960}});
  await page.route('**/*',route=>new URL(route.request().url()).origin===base.origin?route.continue():route.abort());
  page.setDefaultTimeout(12000);
  const observed={events:[],headersSeen:null,connections:0,error:null};
  if(observeStream){
    await page.exposeBinding('qaPauseFrame',(_source,value)=>{
      if(value.status){observed.headersSeen=value.status;observed.connections++;}
      else if(value.error) observed.error=value.error;
      else observed.events.push(value);
    });
    await page.addInitScript(()=>{
      const fetchOriginal=window.fetch;
      window.fetch=async function(...args){
        const response=await fetchOriginal.apply(this,args);
        const url=new URL(args[0] instanceof Request?args[0].url:args[0],location.origin);
        if(url.pathname!=='/v1/cockpit/events/stream') return response;
        void window.qaPauseFrame({status:response.status});
        if(!response.ok) return response;
        void (async()=>{
          try{
            const reader=response.clone().body.getReader();
            const decode=new TextDecoder();
            let buffer='';
            for(;;){
              const {value,done}=await reader.read();
              if(done)break;
              buffer+=(decode.decode(value,{stream:true})).replaceAll('\r\n','\n');
              let end;
              while((end=buffer.indexOf('\n\n'))>=0){
                const frame=buffer.slice(0,end);
                buffer=buffer.slice(end+2);
                const type=frame.match(/^event:\s*(.*)$/m)?.[1];
                const data=frame.match(/^data:\s*(.*)$/m)?.[1];
                if(!type||!data)continue;
                const row=JSON.parse(data);
                void window.qaPauseFrame({type,at:new Date().toISOString(),workflow_id:row.workflow_id,
                  delivery:row.delivery??null,held_by:row.held_by??null,held_until:row.held_until??null,heartbeat_ms:row.heartbeat_ms});
              }
            }
          }catch(error){void window.qaPauseFrame({error:error.name});}
        })();
        return response;
      };
    });
  }
  await page.goto(base.origin);
  await page.getByTestId('auth-provider-api-key').click();
  const field=page.locator('input[name=api_key]');
  await field.fill(key);
  await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  const nav=page.getByTestId('nav-settings').filter({visible:true});
  const skip=page.getByTestId('setup-skip').filter({visible:true});
  await nav.or(skip).first().waitFor();
  if(await skip.isVisible()) await skip.click();
  await nav.waitFor();
  return {page,observed};
}
function stream(headers){
  const abort=new AbortController();
  const events=[];
  const state={events,headersSeen:null,error:null};
  const task=(async()=>{
    try{
      const res=await fetch(new URL('/v1/cockpit/events/stream',base),{headers,signal:abort.signal});
      state.headersSeen=res.status;
      assert.equal(res.status,200);
      let buffer='';
      const decode=new TextDecoder();
      for await(const chunk of res.body){
        buffer+=decode.decode(chunk,{stream:true}).replaceAll('\r\n','\n');
        let end;
        while((end=buffer.indexOf('\n\n'))>=0){
          const frame=buffer.slice(0,end);
          buffer=buffer.slice(end+2);
          const type=frame.match(/^event:\s*(.*)$/m)?.[1];
          const data=frame.match(/^data:\s*(.*)$/m)?.[1];
          if(!type||!data) continue;
          const row=JSON.parse(data);
          events.push({type,at:new Date().toISOString(),workflow_id:row.workflow_id,
            delivery:row.delivery??null,held_by:row.held_by??null,held_until:row.held_until??null,
            heartbeat_ms:row.heartbeat_ms});
        }
      }
    }catch(error){if(!abort.signal.aborted)state.error=error.name+': '+error.message;}
  })();
  streams.push({abort,task});
  return state;
}
async function settings(page){
  await page.getByTestId('nav-settings').filter({visible:true}).first().click();
  await page.getByTestId('settings-area-nav-notifications').filter({visible:true}).first().click();
  const more=page.getByTestId('settings-notification-more-toggle');
  await more.waitFor();
  const active=page.getByTestId('settings-notification-pause-state').filter({visible:true}).first();
  if(!(await active.isVisible()) && (await more.getAttribute('aria-expanded'))==='false') await more.click();
  return page.getByTestId('settings-notification-pause').filter({visible:true}).first();
}
function sseFor(state,id){
  return until(()=>state.events.find(row=>row.type==='workflow.automation_changed'&&row.workflow_id===id),
    'No workflow automation frame '+(state.error??''),15000);
}
const stageName=phase=>'Example approval '+phase;
async function startApproval(author,phase){
  const name=stageName(phase);
  const draft=await api('POST','/v1/workflows/drafts',adminKey,{definition:{name,slug:'qa-approval-'+phase,
    steps:[{kind:'transform',id:'example',language:'javascript',expression:'return 1;'}]}},201);
  const path='/v1/workflows/'+draft.workflow_id;
  const preview=await api('GET',path+'/versions/'+draft.version_id+'/authority-preview?environment=dev',adminKey);
  const result=await author.evaluate(async({path,body})=>{
    const auth=await(await fetch('/v1/cockpit/bootstrap')).json();
    const res=await fetch(path,{method:'POST',headers:{'content-type':'application/json','x-subkit-csrf':auth.csrf_token},body:JSON.stringify(body)});
    const data=await res.json();
    return {status:res.status,state:data.state,code:data.code??null};
  },{path:path+'/pair-approvals',body:{workflow_version_id:draft.version_id,expected_manifest_digest:preview.digest,
    execution_environment:'dev',valid_from:preview.suggested_bounds.valid_from,valid_until:preview.suggested_bounds.valid_until,
    max_runs:1,activation:{expected_current_version_id:null}}});
  assert.deepEqual(result,{status:201,state:'pending',code:null});
  return draft.workflow_id;
}
try{
  const {page,observed:main}=await login(person.key,true);
  const {page:author}=await login(adminKey);
  const other=stream({authorization:'Bearer '+coworker.key});
  await until(()=>main.events.find(row=>row.type==='hello'),'primary SSE hello: HTTP '+main.headersSeen+' '+(main.error??''));
  await until(()=>other.events.find(row=>row.type==='hello'),'coworker SSE hello: HTTP '+other.headersSeen+' '+(other.error??''));
  report.stream={member_status:main.headersSeen,coworker_status:other.headersSeen,heartbeat_ms:main.events[0].heartbeat_ms};
  const section=await settings(page);
  await section.waitFor();
  const clickPause=async (id,method)=>{
    const [response]=await Promise.all([page.waitForResponse(r=>new URL(r.url()).pathname===pause&&r.request().method()===method),
      page.getByTestId('settings-notification-pause-'+id).filter({visible:true}).first().click()]);
    assert.equal(response.status(),200);
    return {at:new Date().toISOString(),...(await response.json())};
  };
  const measure=async phase=>{
    const id=await startApproval(author,phase);
    const [event,coworkerEvent]=await Promise.all([sseFor(main,id),sseFor(other,id)]);
    const item=async who=>(await api('GET','/v1/attention',who.key)).items.filter(row=>row.subject?.id===id);
    const matches=await until(async()=>{
      const items=await item(person);
      return items.find(row=>row.reason==='pair_approval_requested')&&items;
    },'No legitimate pending approval surfaced in attention');
    const {workflow_id:_,...mainFrame}=event;
    const {workflow_id:__,...otherFrame}=coworkerEvent;
    report.phases[phase]={member:mainFrame,coworker:otherFrame,item_count:matches.filter(row=>row.reason==='pair_approval_requested').length,
      coworker_count:(await item(coworker)).filter(row=>row.reason==='pair_approval_requested').length};
    save();
    return report.phases[phase];
  };
  const baseline=await measure('baseline');
  const initialAttention=(await api('GET','/v1/attention',person.key)).items.length;
  assert.equal(baseline.member.delivery,null);
  report.indefinite=await clickPause('resumed','PUT');
  assert.equal(report.indefinite.paused,true);
  assert.equal(report.indefinite.mode,'until_resumed');
  await page.getByTestId('settings-notification-pause-state').filter({visible:true}).first().screenshot({path:'evidence/pause-active.png'});
  const overview=page.getByTestId('nav-overview').filter({visible:true}).first();
  await overview.click();
  await page.getByText('Needs you',{exact:true}).filter({visible:true}).first().waitFor();
  await delay(30000);
  const held=await measure('held');
  const list=page.getByTestId('attention-list');
  await list.getByText(stageName('held'),{exact:false}).first().waitFor();
  report.liveUi={initialAttention,attentionAfterNewApproval:(await api('GET','/v1/attention',person.key)).items.length,
    summary:await page.getByTestId('overview-summary').filter({visible:true}).first().innerText(),target_matches:await list.getByText(stageName('held'),{exact:false}).count(),
    visible_items:await list.locator(':scope > li').count()};
  await list.screenshot({path:'evidence/needs-you.png'});
  report.indefiniteReadback=await api('GET',pause,person.key);
  await settings(page);
  report.resume=await clickPause('resume','DELETE');
  const more=page.getByTestId('settings-notification-more-toggle');
  if((await more.getAttribute('aria-expanded'))==='false') await more.click();
  await page.getByTestId('settings-notification-pause-options').filter({visible:true}).first().screenshot({path:'evidence/pause-resumed.png'});
  await delay(30000);
  await measure('resumed');

  // The user-facing presets are one hour, tomorrow and indefinite. A bounded
  // arbitrary UTC end is supported by the public per-person API.
  const expiry=new Date(Date.now()+51000).toISOString();
  report.timed=await api('PUT',pause,person.key,{mode:'until',until:expiry});
  await delay(30000);
  await measure('timed');
  await delay(Math.max(0,Date.parse(expiry)-Date.now()+31000));
  report.expiredReadback=await api('GET',pause,person.key);
  await measure('expired');
  report.coworkerReadback=await api('GET',pause,coworker.key);
  const log=await api('GET','/v1/audit-log?limit=100',adminKey);
  report.audit=(log.items??[]).filter(row=>['user.notifications_paused','user.notifications_resumed'].includes(row.action))
    .map(row=>({action:row.action,member_actor:row.actor_id===person.id}));
  report.hint_probes=main.events.filter(row=>['hello','ping'].includes(row.type));
  report.transition_elapsed_ms={
    pause:Date.parse(held.member.at)-Date.parse(report.indefinite.at),
    resume:Date.parse(report.phases.resumed.member.at)-Date.parse(report.resume.at),
    expiry:Date.parse(report.phases.expired.member.at)-Date.parse(expiry),
  };
  report.stream.member_connections_before_refresh=main.connections;
  report.stream.closed=Boolean(main.error||other.error);
  await page.getByTestId('nav-overview').filter({visible:true}).first().click();
  await list.getByText(stageName('held'),{exact:false}).first().waitFor();
  await page.reload();
  await list.getByText(stageName('held'),{exact:false}).first().waitFor();
  report.liveUi.refresh_matches=await list.getByText(stageName('held'),{exact:false}).count();
  report.refreshedReadback=await api('GET',pause,person.key);
  report.results={
    pauseClassification:held.member.delivery==='held'&&held.member.held_by==='pause',
    heldAttention:held.item_count===1&&report.liveUi.target_matches===1&&report.liveUi.refresh_matches===1&&
      report.liveUi.attentionAfterNewApproval===report.liveUi.initialAttention+1&&report.liveUi.visible_items===report.liveUi.attentionAfterNewApproval,
    resumedClassification:report.phases.resumed.member.delivery===null,
    timedClassification:report.phases.timed.member.delivery==='held'&&report.phases.timed.member.held_by==='pause'&&
      Date.parse(report.phases.timed.member.held_until)===Date.parse(expiry),
    automaticExpiry:report.expiredReadback.paused===false&&report.phases.expired.member.delivery===null,
    coworkerUnaffected:Object.values(report.phases).every(row=>row.coworker.delivery===null&&row.coworker_count===1),
    auditIdentity:report.audit.length===3&&report.audit.every(row=>row.member_actor),
  };
  report.status=Object.values(report.results).every(Boolean)&&!report.stream.closed&&report.stream.member_connections_before_refresh===1?'passed':'failed';
  if(report.status==='failed')process.exitCode=1;
}catch(error){
  report.diagnostic=error.message.replace(/https?:\/\/[^\s]+/g,'[url]').slice(0,1300);
  process.exitCode=1;
}finally{
  save();
  for(const {abort} of streams)abort.abort();
  await Promise.all(streams.map(({task})=>task));
  await browser.close();
}
