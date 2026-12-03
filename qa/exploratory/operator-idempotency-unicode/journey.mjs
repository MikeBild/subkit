import assert from 'node:assert/strict';
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';


const {QA_BASE: base, QA_OPERATOR_OUTPUT: output, QA_OPERATOR_RUNTIME: runtime,
  QA_OPERATOR_PROJECT: project, QA_OPERATOR_CLI: cli} = process.env;
assert.equal(new URL(base).hostname, '127.0.0.1');
assert.match(project, /^subkit-operator-idempotency-unicode-[a-z0-9]+$/);
const keyPath = join(runtime, 'operator-key');
const record = data => appendFileSync(join(output, 'runtime.jsonl'),
  JSON.stringify({...data, at: new Date().toISOString()}) + '\n');
let key;
const outcomes = [];
const wire = [];

async function http(path, {auth = false, body, method, actor = key, headers = {}} = {}) {
  const resp = await fetch(base + path, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: {...headers, connection: 'close', ...(auth && {authorization: 'Bearer ' + actor}), ...(body !== undefined && {'content-type': 'application/json'})},
    body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(14000),
  });
  const trace = resp.headers.get('traceparent')?.split('-')[1] ?? null;
  wire.push({method: method ?? (body === undefined ? 'GET' : 'POST'), route: path, status: resp.status, trace});
  return {status: resp.status, cache: resp.headers.get('cache-control'),
    retry: resp.headers.get('retry-after'), body: await resp.json().catch(() => ({}))};
}

function goal(id, expected, actual, passed) {
  const verdict = passed ? 'passed' : 'failed';
  outcomes.push({id, expected, actual, status: verdict});
  record({event: 'goal', ...outcomes.at(-1)});
}

const local = await fetch(base + '/v1/identity/local-session', {
  method: 'POST',
  headers: {'content-type': 'application/json',
    'x-subkit-launch-secret': readFileSync('launch-secret', 'utf8').trim()},
  body: JSON.stringify({device_id: 'c9e07787-1ad5-44f4-b6a3-8a46e4cc9a20',
    device_label: 'QA operator launch', owner: {name: 'QA Workspace Owner'}}),
});
assert.equal(local.status, 200);
const installation = (await local.json()).installation_id;
const cookie = local.headers.getSetCookie()[0].split(';', 1)[0];
const session = async (path, body, csrf) => {
  const response = await fetch(base + '/cockpit/i/' + installation + '/api' + path, {
    method: body ? 'POST' : 'GET',
    headers: {cookie, origin: base, 'content-type': 'application/json', ...(csrf && {'x-subkit-csrf': csrf})},
    body: body && JSON.stringify(body),
  });
  assert.ok(response.ok, 'Local operator session HTTP ' + response.status);
  return response.json();
};
const {csrf_token: csrf} = await session('/v1/cockpit/bootstrap');
const who = await session('/v1/identity/whoami');
key = (await session('/v1/identity/api-keys',
  {name: 'QA operator key', owner_kind: 'user', owner_id: who.id}, csrf)).plaintext_key;
assert.ok(key);
writeFileSync(keyPath, key, {mode: 0o600});

async function screenshot(name, path, actor, verify) {
  const {chromium} = await import('playwright');
  const browser = await chromium.launch({executablePath: '/usr/bin/chromium', args: ['--no-sandbox']});
  try {
    const page = await browser.newPage({viewport: {width: 1280, height: 720},
      extraHTTPHeaders: {authorization: 'Bearer ' + actor}});
    const response = await page.goto(base + path);
    assert.equal(response.status(), 200);
    assert.ok(verify(await response.json()), 'Screenshot must show the asserted HTTP readback');
    await page.screenshot({path: join(output, name + '.png')});
  } finally {
    await browser.close();
  }
}

const spec=await http('/openapi.json');
assert.equal(spec.status,200);
const doc=spec.body;
const requestSchema=doc.paths['/v1/executions'].post.requestBody.content['application/json'].schema;
function resolve(node) {
  if (node?.$ref?.startsWith('#/')) return node.$ref.slice(2).split('/').reduce((item,part)=>item[part],doc);
  return node;
}
function findBoundary(node,seen=new Set()) {
  const schema=resolve(node);
  if (!schema || typeof schema!=='object' || seen.has(schema)) return null;
  seen.add(schema);
  const candidate=resolve(schema.properties?.idempotency_key);
  if (candidate?.maxLength===200 && candidate.type==='string') return candidate;
  for (const value of Object.values(schema)) {
    const found=findBoundary(value,seen);
    if (found) return found;
  }
  return null;
}
const contract=findBoundary(requestSchema);
assert.ok(contract,'The released OpenAPI must document maxLength=200 for the JSON body field');
const created=await http('/v1/identity/users',{auth:true,body:{email:'idempotency-second-reader@example.test',
  display_name:'Second readback operator',role:'admin'}});
assert.equal(created.status,201);
const issued=await http('/v1/identity/api-keys',{auth:true,body:{owner_kind:'user',
  owner_id:created.body.id,name:'Idempotency history readback'}});
assert.equal(issued.status,201);
const peer=issued.body.plaintext_key;
const identities=await Promise.all([key,peer].map(actor=>http('/v1/identity/whoami',{auth:true,actor})));
assert.ok(identities.every(item=>item.status===200));
assert.notEqual(identities[0].body.id,identities[1].body.id);

const draft=await http('/v1/workflows/drafts',{auth:true,body:{definition:{
  name:'Synthetic Unicode key receipt',slug:'qa-unicode-key-receipt',
  input_schema:{type:'object',required:['marker'],properties:{marker:{type:'string'}}},
  steps:[{id:'receipt',kind:'transform',language:'javascript',
    expression:'return {result_markdown: "Key boundary receipt: " + input.input.marker};'}],
}}});
assert.equal(draft.status,201);
const workflowId=draft.body.workflow_id;
const workflow='/v1/workflows/'+workflowId;
const bounds=await http(workflow+'/versions/'+draft.body.version_id+'/authority-preview?environment=dev',{auth:true});
assert.equal(bounds.status,200);
const authority=await session(workflow+'/execution-authorities',{
  workflow_version_id:draft.body.version_id,execution_environment:'dev',
  expected_manifest_digest:bounds.body.digest,...bounds.body.suggested_bounds,max_runs:6,
  activation:{expected_current_version_id:null},
},csrf);
const path='/v1/executions';
const historyPath=path+'?workflow_id='+workflowId+'&limit=10';
const launch=(idempotency_key,marker)=>http(path,{auth:true,headers:{'x-subkit-environment':'dev'},
  body:{workflow_id:workflowId,input:{marker},async:true,hold_writes:false,
    execution_authority_id:authority.id,idempotency_key}});
async function history() {
  const response=await http(historyPath,{auth:true,actor:peer});
  assert.equal(response.status,200);
  return response.body.items.map(row=>({id:row.id,status:row.status}));
}
async function reopen(id) {
  for (let attempt=0; attempt<40; attempt++) {
    const response=await http(path+'/'+id,{auth:true,actor:peer});
    assert.equal(response.status,200);
    if (response.body.status==='succeeded') return response.body;
    await sleep(250);
  }
  throw new Error('The positive execution did not reach completion');
}
const atLimit='a'.repeat(199)+'é';
const beyondLimit='b'.repeat(201);
const unicodeLimit='c'.repeat(199)+'🚚';
assert.deepEqual([atLimit, beyondLimit, unicodeLimit].map(value=>Array.from(value).length),[200,201,200]);
const empty=await history();
assert.equal(empty.length,0);
const positive=await launch(atLimit,'control');
assert.equal(positive.status,202);
const id=positive.body.execution_id;
assert.equal((await reopen(id)).result_markdown,'Key boundary receipt: control');
const replay=await launch(atLimit,'control');
assert.equal(replay.body.execution_id,id);
assert.equal(replay.body.idempotent_replay,true);

const invalid=await launch(beyondLimit,'too long');
const afterLimit=await history();
assert.ok([400,422].includes(invalid.status) && typeof invalid.body.code==='string');
assert.deepEqual(afterLimit,[{id,status:'succeeded'}]);
const unicode=await launch(unicodeLimit,'unicode');
let unicodeReplay=null;
let unicodeOutput=false;
if (unicode.status===202) {
  const read=await reopen(unicode.body.execution_id);
  unicodeOutput=read.result_markdown==='Key boundary receipt: unicode';
  unicodeReplay=await launch(unicodeLimit,'unicode');
}
const final=await history();
await screenshot('history-after-unicode-boundary',historyPath,peer,body=>body.items.length===final.length);
const actual={openapi:doc.openapi,minLength:contract.minLength,maxLength:contract.maxLength,
  positive:{points:Array.from(atLimit).length,units:atLimit.length,status:positive.status,replay:replay.body.idempotent_replay,
    sameId:replay.body.execution_id===id},
  overLimit:{points:Array.from(beyondLimit).length,units:beyondLimit.length,status:invalid.status,code:invalid.body.code},
  unicode:{points:Array.from(unicodeLimit).length,units:unicodeLimit.length,status:unicode.status,code:unicode.body.code,
    output:unicodeOutput,replay:unicodeReplay?.body.idempotent_replay ?? null,
    sameId:unicodeReplay ? unicodeReplay.body.execution_id===unicode.body.execution_id : null},
  before:empty,afterNegative:afterLimit,afterFinal:final};
const passed=unicode.status===202 && unicodeOutput && actual.unicode.replay===true &&
  actual.unicode.sameId===true && final.length===2;
goal('api-caller-keeps-unicode-idempotency-key-at-openapi-length-limit',
  'The documented maxLength of 200 accepts a 200-code-point JSON key and permits replay of exactly the same execution. A 201-code-point key is rejected without a stored execution.',
  actual,passed);
await sleep(200);
const logs=readFileSync(join(runtime,'engine.private.log'),'utf8').split('\n').flatMap(line=>{
  try {return [JSON.parse(line)];} catch {return [];}
}).filter(line=>line.path?.startsWith('/v1/executions') ||
  [id,unicode.body.execution_id].filter(Boolean).includes(line.execution_id))
  .map(line=>({at:line.ts,route:line.path ?? null,status:line.status_code ?? line.status ?? null,
     action:line.action,method:line.method ?? null,trace:line.trace_id ?? null,executionId:line.execution_id ?? null}));
const asserted=wire.filter(row=>row.route.startsWith('/v1/executions'));
const missing=asserted.filter(row=>!row.trace || !logs.some(line=>line.trace===row.trace &&
  line.route===row.route.split('?')[0] && line.method===row.method && line.status===row.status));
assert.ok(logs.some(row=>row.executionId===id),'Positive control must record the execution ID in the Engine log');
writeFileSync(join(output,'engine-http.jsonl'),logs.map(row=>JSON.stringify(row)).join('\n')+'\n');
writeFileSync(join(output,'result.json'),JSON.stringify({journeys:outcomes,wire:asserted,missing},null,2)+'\n');
assert.equal(missing.length,0);
if (!passed) process.exitCode=1;
