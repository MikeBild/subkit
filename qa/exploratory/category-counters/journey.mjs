import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'HTTP + CLI', cli: [], http: [], attempts: [] };
const route = '/v1/intake/items';
let cookie, prefix, csrf;
async function api(path, options = {}) {
  const { method = 'GET', body, key, session, headers, binary } = options;
  const response = await fetch(base + path, {
    method, signal: AbortSignal.timeout(20000),
    headers: { ...(body ? { 'content-type': 'application/json' } : {}),
      ...(key ? { authorization: 'Bearer ' + key } : {}),
      ...(session ? { cookie, origin: base, 'x-subkit-csrf': csrf ?? '' } : {}), ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const result = binary ? Buffer.from(await response.arrayBuffer()) : await response.json().catch(() => null);
  report.http.push({ at: now(), path: new URL(path,base).pathname, query: new URL(path,base).search || undefined, method, status: response.status,
    traceId: response.headers.get('x-trace-id'), code: binary ? null : result?.code ?? null });
  return { status: response.status, result, response };
}
async function ok(path, options, expected = 200) {
  const { status, result } = await api(path, options);
  assert.equal(status, expected, path + ' ' + (result?.code ?? ''));
  return result;
}
async function identity(label) {
  const session = true;
  const user = await ok(prefix+'/v1/identity/users',{session,method:'POST',body:{
    email:label+'@example.test',display_name:label,role:'member',invite:{},
  }},201);
  await ok('/v1/identity/invites/redeem',{method:'POST',body:{token:user.invite.plaintext_token}});
  return { id:user.id, key:(await ok(prefix+'/v1/identity/api-keys',{session,method:'POST',body:{
    owner_kind:'user',owner_id:user.id,name:label+' fixture key',
  }},201)).plaintext_key };
}
async function goal(id, contract, expected, assertOutcome) {
  const row = {id,contract,expected,status:'inconclusive'};
  report.attempts.push(row);
  try { await assertOutcome(row); row.status='passed'; }
  catch (error) {row.error=String(error.message).slice(0,500);row.status=error.name==='AssertionError'?'failed':'inconclusive';}
}
try {
  const local=await api('/v1/identity/local-session',{method:'POST',headers:{
    'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim(),
  },body:{device_id:randomUUID(),device_label:'Synthetic HTTP intake',owner:{name:'Fixture owner'}}});
  assert.equal(local.status,200);
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  prefix='/cockpit/i/'+local.result.installation_id+'/api';
  csrf=(await ok(prefix+'/v1/cockpit/bootstrap',{session:true})).csrf_token;
  const first=await identity('collector');
  const observer=await identity('observer');
  assert.notEqual(first.id,observer.id);
  const reader={key:observer.key};
  const reopen=id=>ok(route+'/'+id,reader);
  const post=(body,key=first.key)=>api(route,{method:'POST',body,key});
  const inventory=async()=>(await ok(route,reader)).items.map(item=>item.id).sort();
  const baseBody=(title,body)=>({title,body,captured_at:now(),client_request_id:randomUUID()});
  const status=reply=>({http:reply.status,code:reply.result?.code??null});

  const upload = (filename, content_type, text) => api(route + '/file', {
    method: 'POST', key: first.key, body: {
      filename, content_type, content_base64: Buffer.from(text).toString('base64'),
      client_request_id: randomUUID(), captured_at: now(),
    },
  });
  const files = '/v1/files';
  const savedFile = async (filename, type, text) => {
    const created = await upload(filename, type, text);
    assert.equal(created.status, 201);
    return (await reopen(created.result.id)).attachment.file_id;
  };

  const basis = 'apps/engine/src/api/files-schemas.ts:228-242; apps/engine/src/api/operations/files.ts:208-234; apps/engine/src/files/service/read.ts:74-85';
  const patch = (id, body) => api(files + '/' + id, { method: 'PATCH', body, key: first.key });
  const detail = id => ok(files + '/' + id, reader);
  const matches = async query => (await ok(files + '?' + query, reader)).items.map(file => file.id);

  const categories = '/v1/categories';
  const summary = async category => (await ok(categories,reader)).categories.find(row=>row.category===category);
  const collect = (title,category) => ok(route,{key:first.key,method:'POST',body:{...baseBody(title,'Synthetic inbox content.'),category}},201);
  const cross = 'qa-shared-inventory';
  await goal('catalog-category-counts-reconcile-distinct-resource-kinds',
    'packages/cli-core/src/engine-api/openapi.json:36762-36774,75129-75148',
    'One workflow, one file and one inbox item in the same category contribute one to each kind and three in total in both HTTP and CLI.', async row=>{
      const workflow = await ok('/v1/workflows',{method:'POST',key:first.key,body:{
        name:'Synthetic route inventory',slug:'qa-route-inventory',
        steps:[{kind:'transform',id:'out',language:'javascript',expression:'return 1;'}],
      }},201);
      await ok('/v1/workflows/'+workflow.id+'/metadata',{method:'PATCH',key:first.key,body:{category:cross}});
      const file = await savedFile('Inventory ledger.txt','text/plain','Unique synthetic ledger.');
      assert.equal((await patch(file,{category:cross})).status,200);
      const item = await collect('Shared tracking note',cross);
      const unrelated = await collect('Different inventory','qa-sibling-inventory');
      const wf=(await ok('/v1/workflows?category='+cross,reader)).items.map(x=>x.id);
      const ff=await matches('category='+cross);
      const ii=(await ok(route+'?category='+cross,reader)).items.map(x=>x.id);
      const http=await summary(cross);
      const args=['categories','list','--json'];
      const cli=spawnSync(env.QA_SIGNED_CLI,args,{encoding:'utf8',timeout:25000,env:{
        PATH:env.PATH,HOME:env.QA_RUNTIME+'/home',SUBKIT_ENGINE_URL:base,SUBKIT_API_KEY:first.key,
        NO_COLOR:'1',NO_UPDATE_CHECK:'1',
      }});
      report.cli.push({args,exit:cli.status,stdout:cli.stdout,stderr:cli.stderr});
      if (cli.status!==0) throw new Error('Signed CLI category list failed.');
      report.http.push({at:now(),path:categories,method:'GET',status:200,surface:'CLI'});
      const cliRow=JSON.parse(cli.stdout).find(x=>x.category===cross);
      row.actual={wf,ff,ii,http,cliRow,excluded:unrelated.id};
      assert.deepEqual(wf,[workflow.id]);
      assert.deepEqual(ff,[file]);
      assert.deepEqual(ii,[item.id]);
      const expected={category:cross,total:3,workflow:1,file:1,intake:1,connector:0,knowledge_source:0,skill:0,task:0};
      assert.deepEqual({category:http.category,total:http.total,...http.counts},expected);
      assert.deepEqual(cliRow,expected);
    });
  await goal('catalog-category-open-intake-counters-track-review-transition',
    'packages/cli-core/src/engine-api/openapi.json:36765-36790,75129-75148',
    'Advancing one of two inbox items into review changes the category counters from two collected to one collected and one reviewing without changing total inventory.', async row=>{
      const category='qa-open-review';
      const target=await collect('Review the synthetic route',category);
      const sibling=await collect('Leave this route collected',category);
      const before=await summary(category);
      const changed=await api(route+'/'+target.id,{method:'PATCH',key:first.key,
        body:{expected_version:target.version,state:'reviewing'}});
      const after=await summary(category);
      const saved=await reopen(target.id);
      const control=await reopen(sibling.id);
      row.actual={before,after,changed:status(changed),target:{id:saved.id,state:saved.state},
        sibling:{id:control.id,state:control.state}};
      assert.equal(changed.status,200);
      assert.deepEqual(before.intake_open,{collected:2,reviewing:0});
      assert.deepEqual(after.intake_open,{collected:1,reviewing:1});
      assert.equal(before.total,2);
      assert.equal(after.total,before.total);
      assert.equal(after.counts.intake,2);
      assert.equal(saved.state,'reviewing');
      assert.equal(control.state,'collected');
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
