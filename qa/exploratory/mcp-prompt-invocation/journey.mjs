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
  const inventory=async()=> (await list()).prompts;
  const getText=async x=>(await get(x)).messages[0].content.text;
  const patch=(x,body)=>ok('/v1/skills/'+x.id,{...author,method:'PATCH',body});
  async function refused(params){
    try { await client.rpc('prompts/get',params); }
    catch(error) {
      assert.equal(error.code,'ERR_ASSERTION');
      const result=JSON.parse(error.message);
      assert.equal(result.code,-32602);return result;
    }
    assert.fail('expected an InvalidParams response');
  }
  await goal('mcp-prompt-reopens-edited-instructions-in-current-session',doc+':130-176',
    'An already-connected MCP client reads the new saved instructions after an HTTP body edit.',async row=>{
    const skill=await create('Prompt body refresh fixture',{body:'Original instruction for a synthetic roster.'});
    const before=await getText(skill);
    const body='Nouvelle liste pour Zürich et 東京.';
    await patch(skill,{body});
    row.actual={before,mcp:await getText(skill),http:(await read(skill)).body};
    assert.deepEqual(row.actual,{before:'Original instruction for a synthetic roster.',mcp:body,http:body});
  });
  await goal('mcp-prompt-picker-distinguishes-identical-display-titles',doc+':19-26,113-136',
    'Two active skills with the same display title remain separately callable by their distinct prompt names.',async row=>{
    const title='Shared synthetic title';
    const a=await create(title,{body:'Instruction for the east wing.'}),b=await create(title,{body:'Instruction for the west wing.'});
    const entries=(await inventory()).filter(x=>x.title===title);
    row.actual={names:entries.map(x=>x.name).sort(),texts:[await getText(a),await getText(b)],http:[(await read(a)).body,(await read(b)).body]};
    assert.deepEqual(row.actual,{names:[name(a),name(b)].sort(),texts:['Instruction for the east wing.','Instruction for the west wing.'],http:['Instruction for the east wing.','Instruction for the west wing.']});
  });
  await goal('mcp-prompts-archiving-removes-published-entry',doc+':113-128',
    'Archiving a published skill removes only its prompt from an already-established picker session.',async row=>{
    const a=await create('Prompt to archive'),b=await create('Prompt to retain');
    const check=async()=>{const seen=new Set((await inventory()).map(x=>x.name));return [seen.has(name(a)),seen.has(name(b))];};
    const before=await check();
    await patch(a,{status:'archived'});
    row.actual={before,after:await check(),independent:[(await read(a)).status,(await read(b)).status]};
    assert.deepEqual(row.actual,{before:[true,true],after:[false,true],independent:['archived','active']});
  });
  await goal('mcp-prompt-unknown-argument-retries-without-values',doc+':48-67,153-164',
    'An undeclared argument gets an explicit InvalidParams response, and omitting it opens the unchanged instructions.',async row=>{
    const skill=await create('Argument recovery fixture');
    const baseline=(await read(skill)).body;
    const error=await refused({name:name(skill),arguments:{region:'Zürich'}});
    row.actual={error,readback:await getText(skill),stored:(await read(skill)).body};
    assert.equal(error.message,'MCP error -32602: Unknown prompt argument: region');
    assert.equal(row.actual.readback,baseline);assert.equal(row.actual.stored,baseline);
  });
  await goal('mcp-prompt-display-title-is-not-a-protocol-key',doc+':130-139',
    'Passing the human title as a prompt name is rejected, while the advertised protocol key opens the same skill.',async row=>{
    const title='Display title is not an identifier';
    const skill=await create(title);
    const before=await read(skill);
    const error=await refused({name:title});
    const advertised=(await inventory()).find(x=>x.name===name(skill)), opened=await get(skill);
    row.actual={error,listed:advertised?.title,opened:opened.description,stored:(await read(skill)).body};
    assert.equal(error.message,'MCP error -32602: unknown prompt: '+title);assert.equal(row.actual.listed,title);
    assert.equal(row.actual.opened,title);assert.equal(row.actual.stored,before.body);
  });
  await goal('mcp-prompt-picker-omits-arguments-when-none-declared',doc+':33-45,118-125',
    'A prompt with no declared inputs does not advertise an argument form, and it opens with an empty argument map.',async row=>{
    const skill=await create('No argument form needed');
    const entry=(await inventory()).find(x=>x.name===name(skill));
    assert.ok(entry);
    const explicit=await client.rpc('prompts/get',{name:name(skill),arguments:{}});
    const implicit=await get(skill);
    row.actual={advertised:Object.hasOwn(entry,'arguments'),equal:JSON.stringify(explicit)===JSON.stringify(implicit),stored:(await read(skill)).body,text:implicit.messages[0].content.text};
    assert.equal(row.actual.advertised,false);assert.equal(row.actual.equal,true);assert.equal(row.actual.text,row.actual.stored);
  });
} catch (error) {
  report.setup_error=String(error.message).slice(0,800);
} finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json',JSON.stringify(report,null,2)+'\n');
}
