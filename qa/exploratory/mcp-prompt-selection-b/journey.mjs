import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { Client } from '../mcp-member-task/client.mjs';

const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'MCP with independent Engine HTTP readback', http: [], mcp: [], attempts: [] };
const trace = () => randomBytes(16).toString('hex');
let cookie, prefix, csrf;

async function http(path, { method = 'GET', body, key, session, headers = {} } = {}) {
  const id = trace();
  const response = await fetch(base + path, { method, signal: AbortSignal.timeout(20000), headers: {
    'x-trace-id': id, ...(body ? { 'content-type': 'application/json' } : {}),
    ...(key ? { authorization: 'Bearer ' + key } : {}),
    ...(session ? { cookie, origin: base, 'x-subkit-csrf': csrf ?? '' } : {}), ...headers,
  }, ...(body ? { body: JSON.stringify(body) } : {}) });
  const result = await response.json().catch(() => null);
  report.http.push({ at: now(), path: new URL(path, base).pathname, method, status: response.status,
    traceId: response.headers.get('x-trace-id') ?? id, code: result?.code ?? null });
  return { status: response.status, result, response };
}

async function ok(path, options, status = 200) {
  const out = await http(path, options);
  if (out.status !== status) throw new Error(methodLabel(options) + ' ' + path + ' returned ' + out.status + ' ' + (out.result?.code ?? ''));
  return out.result;
}

function methodLabel(options) {
  return options?.method ?? 'GET';
}

async function goal(id, contract, expected, check) {
  const row = { id, contract, expected, status: 'inconclusive' };
  report.attempts.push(row);
  try { await check(row); row.status = 'passed'; }
  catch (error) {
    row.error = String(error.message).slice(0, 900);
    row.status = error.name === 'AssertionError' ? 'failed' : 'inconclusive';
  }
}

function definition(name) {
  const goal = 'Review a synthetic inventory tally.';
  return {
    name, goal, done_when: 'Report the tally', environment: 'dev',
    plan: { title: 'Review', goal, cancelled: false, completion_step_id: null, steps: [{
      id: 'review', label: 'Review the tally', depends_on: [], evidence_ids: [], note: null,
      progress: 'open', next_action: null,
      criterion: { kind: 'assessment', description: 'Tally reviewed', result: null },
    }] },
    bindings: { workflow_ids: [], connector_ids: [], skill_slugs: [], web_search: false },
  };
}
try {
  const local = await http('/v1/identity/local-session', { method:'POST', headers:{
    'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim(),
  }, body:{device_id:randomUUID(),device_label:'Synthetic prompt and resource catalog',owner:{name:'Fixture owner'}} });
  assert.equal(local.status,200);
  cookie = local.response.headers.getSetCookie()[0].split(';')[0];
  prefix = '/cockpit/i/' + local.result.installation_id + '/api';
  const session = {session:true};
  csrf = (await ok(prefix+'/v1/cockpit/bootstrap',session)).csrf_token;
  const owner = await ok(prefix+'/v1/identity/whoami',session);
  async function keyFor(id, name) {
    return (await ok(prefix+'/v1/identity/api-keys',{...session,method:'POST',body:{
      owner_kind:'user',owner_id:id,name,scopes:['*','mcp:authoring','mcp:admin'],
    }},201)).plaintext_key;
  }
  const author = {key:await keyFor(owner.id,'Fixture curator')};
  const reader = await ok(prefix+'/v1/identity/users',{...session,method:'POST',body:{
    email:'knowledge-observer@example.test',display_name:'Independent knowledge reader',role:'admin',invite:{},
  }},201);
  await ok('/v1/identity/invites/redeem',{method:'POST',body:{token:reader.invite.plaintext_token}});
  assert.notEqual(owner.id,reader.id);
  const peer = {key:await keyFor(reader.id,'Independent knowledge reader')};
  const client = new Client(base,'Synthetic task operator',author.key,report.mcp,trace);
  await client.initialize();
  await client.refresh();
  async function tool(name, args) {
    const value = await client.call(name,args,{includeProtocolStatus:true});
    assert.equal(value.protocol_error,false);
    return value.data ?? value;
  }
  const doc='apps/engine/src/mcp/capabilities/prompts.ts';
  const paging='apps/engine/src/mcp/capabilities/pagination.ts';
  const create=(title,extra={})=>ok('/v1/skills',{...author,method:'POST',body:{title,scope:'global',
    status:'active',body:'Inventory review instructions.',...extra}},201);
  const read=x=>ok('/v1/skills/'+x.id,peer);
  const name=x=>'skill_'+x.id;
  const list=(cursor)=>client.rpc('prompts/list',cursor?{cursor}:{});
  const get=x=>client.rpc('prompts/get',{name:name(x)});
  const a=await create('Inventory alpha');
  const b=await create('Inventaire Zürich');
  await goal('mcp-prompts-newest-active-order-b',doc+':114-130','The newer active prompt comes before the older active prompt',async row=>{
    const [older,newer]=await Promise.all([read(a),read(b)]);
    const items=(await list()).prompts;
    const first=items.findIndex(x=>x.name===name(newer));
    const second=items.findIndex(x=>x.name===name(older));
    row.actual={first,second,firstTitle:items[first]?.title,secondTitle:items[second]?.title,created:[older.created_at,newer.created_at]};
    assert.ok(first>=0&&second>first);
    assert.deepEqual([row.actual.firstTitle,row.actual.secondTitle],[newer.title,older.title]);
  });
  await goal('mcp-prompts-without-examples-keeps-single-user-turn-b',doc+':158-179','A saved skill without examples opens as only the original user message',async row=>{
    const fixture=await create('Single instruction',{examples:[]});
    const saved=await read(fixture);
    const result=await get(fixture);
    row.actual={title:saved.title,examples:saved.examples??[],messages:result.messages};
    assert.deepEqual(row.actual.examples,[]);
    assert.deepEqual(result.messages,[{role:'user',content:{type:'text',text:saved.body}}]);
  });
  await goal('mcp-prompts-literal-template-markers-b',doc+':69-73,158-178','Without a supplied argument, a literal marker in instructions remains unchanged',async row=>{
    const body='Review {{ region }} and record the exact name Zürich.';
    const fixture=await create('Literal worksheet marker',{body});
    const saved=await read(fixture);
    const result=await get(fixture);
    row.actual={saved:saved.body,rendered:result.messages[0]?.content.text};
    assert.equal(saved.body,body);
    assert.equal(row.actual.rendered,body);
  });
  await goal('mcp-prompts-published-after-draft-activation-b',doc+':114-130; apps/engine/src/api/operations/skills.ts:421-438','A draft is absent from the prompt picker until activated',async row=>{
    const draft=await create('Draft dispatch template',{status:'draft'});
    const before=(await list()).prompts.some(x=>x.name===name(draft));
    const savedBefore=await read(draft);
    const active=await ok('/v1/skills/'+draft.id+'/activate',{...author,method:'POST'});
    const savedAfter=await read(draft);
    const after=(await list()).prompts.find(x=>x.name===name(draft));
    row.actual={before,after:after?.title,httpBefore:savedBefore.status,httpAfter:savedAfter.status,activate:active.status};
    assert.equal(savedBefore.status,'draft');
    assert.equal(before,false);
    assert.equal(savedAfter.status,'active');
    assert.equal(after?.title,savedAfter.title);
  });
  const fixtures=[];
  async function pagedFixtures(){
    if(!fixtures.length)for(let i=0;i<101;i++)fixtures.push(await create('Synthetic dispatch prompt '+i));
    return fixtures;
  }
  await goal('mcp-prompts-page-boundary-without-gaps-b',doc+':114-130; '+paging+':3-4,31-45','Following the issued cursor lists all the synthetic prompts once across a 100-item boundary',async row=>{
    const seeds=await pagedFixtures();
    const first=await list();
    assert.equal(first.prompts.length,100);
    assert.ok(first.nextCursor);
    const second=await list(first.nextCursor);
    const returned=[...first.prompts,...second.prompts];
    const ids=returned.map(x=>x.name);
    const witness=await read(seeds[0]);
    row.actual={first:first.prompts.length,second:second.prompts.length,unique:new Set(ids).size,witness:witness.title,seen:seeds.filter(x=>ids.includes(name(x))).length,next:!!second.nextCursor};
    assert.equal(second.nextCursor,undefined);
    assert.equal(new Set(ids).size,ids.length);
    assert.equal(row.actual.seen,seeds.length);
    assert.equal(returned.find(x=>x.name===name(witness))?.title,witness.title);
  });
  await goal('mcp-prompts-recover-from-invalid-cursor-b',paging+':14-29','An invalid saved cursor returns the protocol invalid-params error and the valid continuation still selects the same next page',async row=>{
    const seeds=await pagedFixtures();
    const first=await list();
    assert.ok(first.nextCursor);
    const before=(await list(first.nextCursor)).prompts.map(x=>x.name);
    let error;
    try {await list('not-a-prompt-cursor');} catch(e){try{error=JSON.parse(e.message);}catch{throw e;}}
    const after=(await list(first.nextCursor)).prompts.map(x=>x.name);
    const witness=await read(seeds[0]);
    row.actual={code:error?.code,message:error?.message,before,after,httpWitness:witness.title};
    assert.equal(error?.code,-32602);
    assert.deepEqual(after,before);
    assert.ok(after.includes(name(witness)));
  });
} catch (error) {
  report.setup_error=String(error.message).slice(0,800);
} finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
