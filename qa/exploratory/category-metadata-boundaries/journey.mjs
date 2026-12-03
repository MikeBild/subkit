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
  const owner = await ok(prefix+'/v1/identity/whoami',{session:true});
  const ownerKey = (await ok(prefix+'/v1/identity/api-keys',{session:true,method:'POST',body:{
    owner_kind:'user',owner_id:owner.id,name:'Category metadata test author',
  }},201)).plaintext_key;
  const edit = (name, before, purpose, aliases) => api(categories+'/'+name+'/rename',{
    key:ownerKey,method:'POST',body:{to:name,purpose,aliases,
      expected_source_revision:before.revision,expected_target_revision:before.revision},
  });
  const metadata = rec => ({purpose:rec.purpose,purpose_source:rec.purpose_source,aliases:rec.aliases,revision:rec.revision,total:rec.total});

  await goal('catalog-category-alias-limit-preserves-saved-metadata',
    'packages/cli-core/src/engine-api/openapi.json:36923-36970,75154-75217',
    'A category accepts 32 aliases. An edit with 33 returns 400 invalid_request and leaves the saved metadata unchanged.',async row=>{
      const category='qa-alias-size';
      const item=await collect('Alias limit fixture',category);
      const seed=await summary(category);
      const aliases=Array.from({length:32},(_,n)=>'dispatch '+(n+1));
      const positive=await edit(category,seed,'Manual inventory purpose',aliases);
      const before=await summary(category);
      const over=await edit(category,before,'This change must not persist',[...aliases,'dispatch extra']);
      const after=await summary(category);
      const saved=await reopen(item.id);
      row.actual={positive:status(positive),before:metadata(before),over:status(over),
        after:metadata(after),member:{id:saved.id,category:saved.category}};
      assert.equal(positive.status,200);
      assert.deepEqual(before.aliases,aliases);
      assert.equal(before.purpose,'Manual inventory purpose');
      assert.deepEqual(status(over),{http:400,code:'invalid_request'});
      assert.deepEqual(metadata(after),metadata(before));
      assert.equal(saved.category,category);
    });

  await goal('catalog-category-clear-purpose-without-moving-members',
    'packages/cli-core/src/engine-api/openapi.json:36726-36774,36923-36970',
    'Saving a null purpose without preserving the old one clears the manual purpose but keeps aliases and category members.',async row=>{
      const category='qa-purpose-reset';
      const item=await collect('Purpose reset fixture',category);
      const seed=await summary(category);
      const aliases=['old dispatch'];
      const positive=await edit(category,seed,'Manuelle Prüfung · 東京',aliases);
      const before=await summary(category);
      const reset=await edit(category,before,null,aliases);
      const after=await summary(category);
      const saved=await reopen(item.id);
      const args=['categories','list','--json'];
      const cli=spawnSync(env.QA_SIGNED_CLI,args,{encoding:'utf8',timeout:25000,env:{
        PATH:env.PATH,HOME:env.QA_RUNTIME+'/home',SUBKIT_ENGINE_URL:base,SUBKIT_API_KEY:observer.key,
        NO_COLOR:'1',NO_UPDATE_CHECK:'1',
      }});
      report.cli.push({args,exit:cli.status,stdout:cli.stdout,stderr:cli.stderr});
      if (cli.status!==0) throw new Error('Signed CLI category list failed.');
      report.http.push({at:now(),path:categories,method:'GET',status:200,surface:'CLI'});
      const cliRow=JSON.parse(cli.stdout).find(x=>x.category===category);
      row.actual={positive:status(positive),before:metadata(before),reset:status(reset),
        after:metadata(after),member:{id:saved.id,category:saved.category},cliRow};
      assert.equal(positive.status,200);
      assert.equal(before.purpose,'Manuelle Prüfung · 東京');
      assert.equal(before.purpose_source,'human');
      assert.equal(reset.status,200);
      assert.equal(after.purpose,null);
      assert.equal(after.purpose_source,null);
      assert.deepEqual(after.aliases,aliases);
      assert.equal(saved.category,category);
      assert.equal(cliRow.intake,1);
      assert.equal(cliRow.total,1);
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
