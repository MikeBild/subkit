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
  const list=query=>ok(route+'?'+query,reader);
  const ids=reply=>reply.items.map(item=>item.id);
  const item=id=>ok(route+'/'+id,reader);
  const patch=(id,lifecycle)=>api(route+'/'+id+'/metadata',{...author,method:'PATCH',body:{lifecycle}});

  await goal('http-workflow-catalog-applies-explicit-name-order',
    'apps/engine/src/api/operations/workflows.ts:37-48,146-160; apps/engine/src/http/openapi.ts:30-38',
    'Name order is applied before pagination. An unsupported sort returns 400 bad_request and does not alter the saved inventory.',async row=>{
      const third=await create('qa-third');
      const first=await create('qa-first');
      const second=await create('qa-second');
      const base='name_contains=qa-&sort=name';
      const before=await list(base+'&order=asc&limit=200');
      const rejected=await api(route+'?sort=not-a-sort',{key:authorKey});
      const ascending=await list(base+'&order=asc&limit=2');
      const descending=await list(base+'&order=desc&limit=2');
      const after=await list(base+'&order=asc&limit=200');
      row.actual={before:ids(before),ascending:ids(ascending),descending:ids(descending),after:ids(after),
        totals:[before.total,ascending.total,descending.total,after.total],rejected:{status:rejected.status,code:rejected.result?.code}};
      assert.deepEqual(row.actual.rejected,{status:400,code:'bad_request'});
      assert.deepEqual(row.actual.before,[first.id,second.id,third.id]);
      assert.deepEqual(row.actual.ascending,[first.id,second.id]);
      assert.deepEqual(row.actual.descending,[third.id,second.id]);
      assert.deepEqual(row.actual.after,row.actual.before);
      assert.deepEqual(row.actual.totals,[3,3,3,3]);
    });

  await goal('http-workflow-archive-and-restore-update-lifecycle-filters',
    'http-api.en.md:83-106; apps/engine/src/api/operations/workflows.ts:37-43,347-400',
    'An archived workflow leaves the active list and appears in the archived list. Reactivation reverses the change without replacing its definition.',async row=>{
      const target=await create('qa-lifecycle-target');
      const control=await create('qa-lifecycle-control');
      const getLists=async()=>{
        const [active,archived]=await Promise.all(['active','archived'].map(status=>list('name_contains=qa-lifecycle&status='+status)));
        return {active:ids(active).sort(),archived:ids(archived).sort(),totals:[active.total,archived.total]};
      };
      const definitionBefore=await item(target.id);
      const before=await getLists();
      const archive=await patch(target.id,'archived');
      const archived=await getLists();
      const archivedDetail=await item(target.id);
      const restore=await patch(target.id,'active');
      const restored=await getLists();
      const definitionAfter=await item(target.id);
      row.actual={before,archived,restored,archive:archive.status,restore:restore.status,
        versions:[definitionBefore.current_version_id,archivedDetail.current_version_id,definitionAfter.current_version_id],
        lifecycle:[definitionBefore.lifecycle,archivedDetail.lifecycle,definitionAfter.lifecycle]};
      assert.deepEqual([archive.status,restore.status],[200,200]);
      assert.deepEqual(before,{active:[target.id,control.id].sort(),archived:[],totals:[2,0]});
      assert.deepEqual(archived,{active:[control.id],archived:[target.id],totals:[1,1]});
      assert.deepEqual(restored,before);
      assert.deepEqual(row.actual.lifecycle,['active','archived','active']);
      assert.ok(row.actual.versions.every(version=>version===definitionBefore.current_version_id));
      assert.deepEqual(definitionAfter.definition,definitionBefore.definition);
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
