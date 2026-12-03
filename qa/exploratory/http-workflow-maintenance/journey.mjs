import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'HTTP', http: [], attempts: [] };
const route = '/v1/workflows';
const docs = 'apps/engine/src/http/reference/http-api.en.md';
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
  report.http.push({ at: now(), path: new URL(path, base).pathname, query: new URL(path, base).search || undefined, method, status: response.status,
    traceId: response.headers.get('x-trace-id'), code: binary ? null : result?.code ?? null });
  return { status: response.status, result, response };
}
async function ok(path, options, expected = 200) {
  const { status, result } = await api(path, options);
  assert.equal(status, expected, path + ' ' + (result?.code ?? ''));
  return result;
}
async function identity(label,role='member') {
  const session = true;
  const user = await ok(prefix+'/v1/identity/users',{session,method:'POST',body:{
    email:label+'@example.test',display_name:label,role,invite:{},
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
  },body:{device_id:randomUUID(),device_label:'Synthetic HTTP workflow checks',owner:{name:'Fixture owner'}}});
  assert.equal(local.status,200);
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  prefix='/cockpit/i/'+local.result.installation_id+'/api';
  csrf=(await ok(prefix+'/v1/cockpit/bootstrap',{session:true})).csrf_token;
  const session = { session: true };
  const owner = await ok(prefix+'/v1/identity/whoami', session);
  const authorKey = (await ok(prefix+'/v1/identity/api-keys', {
    ...session, method:'POST', body:{owner_kind:'user',owner_id:owner.id,name:'Workflow fixture author'},
  },201)).plaintext_key;
  const independent = await identity('reader');
  assert.notEqual(owner.id, independent.id);
  const reader = {key: independent.key};
  const author = {key: authorKey};
  const definition = (slug, revision) => ({
    slug, name: slug, steps: [{kind:'transform',id:'out',language:'javascript',expression:'return '+revision+';'}],
  });
  const create = slug => ok(route,{...author,method:'POST',body:definition(slug,1)},201);
  const update = (id, slug, revision) => ok(route+'/'+id,{
    ...author,method:'PUT',body:definition(slug,revision),
  });
  const patchCategory = (id, category) => ok(route+'/'+id+'/metadata',{
    ...author,method:'PATCH',body:{category},
  });
  const statusCode = reply => ({status:reply.status,code:reply.result?.code??null});

  const listing=params=>ok(route+'?'+new URLSearchParams({limit:200,...params}),reader);
  const history=id=>ok(route+'/'+id+'/history',reader);
  const metadata=(id,body)=>ok(route+'/'+id+'/metadata',{...author,method:'PATCH',body});
  const ids=list=>list.items.map(x=>x.id);
  await goal('http-workflow-validation-does-not-create-inventory-entry',
    'apps/engine/src/api/operations/workflow-authoring.ts:145-165',
    'Validating a new workflow succeeds without adding it to the independent inventory.',async row=>{
    const slug='qa-validation-only';
    const before=await listing({name_contains:slug});
    const check=await ok(route+'/validate',{...author,method:'POST',body:definition(slug,1)});
    const after=await listing({name_contains:slug});
    const saved=await create(slug);
    const positive=await listing({name_contains:slug});
    row.actual={check,before:before.total,after:after.total,positive:ids(positive)};
    assert.equal(check.ok,true);
    assert.deepEqual([before.total,after.total],[0,0]);
    assert.deepEqual(ids(positive),[saved.id]);
  });
  await goal('http-workflow-history-metadata-edit-preserves-checksums',
    'apps/engine/src/api/operations/workflows.ts:346-354 and apps/engine/src/http/routes/workflow-versions.ts:13-27,102-115',
    'Renaming a workflow saves its new title without creating or rewriting any stored definition version.',async row=>{
    const slug='qa-history-checksum';
    const item=await create(slug);
    await update(item.id,slug,2);
    const before=await history(item.id);
    await metadata(item.id,{name:'Renamed history fixture'});
    const edited=await ok(route+'/'+item.id,reader);
    const after=await history(item.id);
    const project=list=>list.items.map(x=>({version:x.version,checksum:x.checksum}));
    row.actual={name:edited.name,before:project(before),after:project(after)};
    assert.equal(edited.name,'Renamed history fixture');
    assert.deepEqual(row.actual.before.map(x=>x.version),[2,1]);
    assert.ok(row.actual.before.every(x=>x.checksum.length>0));
    assert.deepEqual(row.actual.after,row.actual.before);
  });
  await goal('http-workflow-name-filter-ignores-description-matches',
    'apps/engine/src/api/operations/workflows.ts:39-48,144-154',
    'The name-only filter includes a workflow named Azure Sparrow and excludes one that mentions it only in its description.',async row=>{
    const a=await create('qa-named-fixture');
    const b=await create('qa-described-fixture');
    await metadata(a.id,{name:'Azure Sparrow checklist'});
    await metadata(b.id,{description:'Azure Sparrow checklist'});
    const name=await listing({name_contains:'Azure Sparrow'});
    const lookup=await ok(route+'/'+b.id,reader);
    row.actual={matched:ids(name),excludedName:lookup.name,excludedDescription:lookup.description};
    assert.equal(lookup.description,'Azure Sparrow checklist');
    assert.notEqual(lookup.name,'Azure Sparrow checklist');
    assert.deepEqual(ids(name),[a.id]);
  });
  await goal('http-workflow-archive-separates-lifecycle-inventories',
    'apps/engine/src/api/operations/workflows.ts:39-48,346-354',
    'A newly archived workflow leaves the active inventory and remains visible when archived is selected.',async row=>{
    const a=await create('qa-archive-inventory-a');
    const b=await create('qa-archive-inventory-b');
    const before=await listing({name_contains:'qa-archive-inventory',status:'active'});
    await metadata(a.id,{lifecycle:'archived'});
    const active=await listing({name_contains:'qa-archive-inventory',status:'active'});
    const archived=await listing({name_contains:'qa-archive-inventory',status:'archived'});
    row.actual={before:ids(before).sort(),active:ids(active),archived:ids(archived)};
    assert.deepEqual(row.actual.before,[a.id,b.id].sort());
    assert.deepEqual(row.actual.active,[b.id]);
    assert.deepEqual(row.actual.archived,[a.id]);
  });
  await goal('http-workflow-delete-removes-only-selected-inventory-entry',
    'apps/engine/src/api/operations/workflow-authoring.ts:231-254',
    'Deleting one workflow removes only its inventory entry and the unrelated workflow remains readable.',async row=>{
    const a=await create('qa-delete-inventory-a');
    const b=await create('qa-delete-inventory-b');
    const before=await listing({name_contains:'qa-delete-inventory'});
    const done=await api(route+'/'+a.id,{...author,method:'DELETE'});
    const after=await listing({name_contains:'qa-delete-inventory'});
    const retained=await ok(route+'/'+b.id,reader);
    row.actual={before:ids(before).sort(),after:ids(after),status:done.status,retained:retained.id};
    assert.deepEqual(row.actual.before,[a.id,b.id].sort());
    assert.equal(done.status,204);
    assert.deepEqual(row.actual.after,[b.id]);
    assert.equal(retained.id,b.id);
  });
  await goal('http-workflow-history-attributes-version-to-editor',
    'apps/engine/src/http/routes/workflow-versions.ts:15-26,102-115 and apps/engine/src/api/operations/workflow-authoring.ts:187-195',
    'Version history attributes the first definition and a later edit to their respective human editors.',async row=>{
    const editor=await identity('second-editor','admin');
    const slug='qa-version-editor';
    const item=await create(slug);
    await ok(route+'/'+item.id,{key:editor.key,method:'PUT',body:definition(slug,2)});
    const readback=await history(item.id);
    row.actual={versions:readback.items.map(v=>({version:v.version,author:v.author})),owner:owner.id,editor:editor.id};
    assert.deepEqual(row.actual.versions,[{version:2,author:{kind:'user',id:editor.id}},{version:1,author:{kind:'user',id:owner.id}}]);
  });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
