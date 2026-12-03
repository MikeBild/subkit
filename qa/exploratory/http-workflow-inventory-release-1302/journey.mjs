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
  const update = (id, slug, revision) => ok(route+'/'+id,{
    ...author,method:'PUT',body:definition(slug,revision),
  });
  const patchCategory = (id, category) => ok(route+'/'+id+'/metadata',{
    ...author,method:'PATCH',body:{category},
  });
  const statusCode = reply => ({status:reply.status,code:reply.result?.code??null});

  await goal('http-workflow-inventory-pages-category-only-search-matches',
    docs+':112,212-216; apps/engine/src/http/openapi.ts:30-38',
    'Category-only matches appear once across offset pages, total excludes the unrelated workflow, and limit 201 returns 400 bad_request.',async row=>{
      const added = [];
      for (const slug of ['count-parcels','reconcile-boxes','inspect-trays']) {
        const workflow = await create(slug);
        added.push(workflow.id);
        await patchCategory(workflow.id,'north-warehouse');
      }
      const other = await create('file-invoices');
      await patchCategory(other.id,'south-office');
      const inventory = await ok(route+'?limit=200',reader);
      const expected = inventory.items.filter(item=>added.includes(item.id));
      const control = inventory.items.find(item=>item.id===other.id);
      if (expected.length!==3 || !expected.every(item=>item.category==='north-warehouse') || control?.category!=='south-office') {
        throw new Error('The independent control does not see the four seeded workflows with their assigned categories.');
      }
      const query = route+'?q=warehouse';
      const invalid = await api(query+'&limit=201',author);
      const replies = [];
      for (const offset of [0,2,4]) replies.push(await api(query+'&limit=2&offset='+offset,reader));
      row.actual = {expectedIds:expected.map(item=>item.id),excludedId:control.id,rejected:statusCode(invalid),
        pages:replies.map(reply=>({...statusCode(reply),total:reply.result?.total,ids:reply.result?.items?.map(item=>item.id)}))};
      assert.deepEqual(row.actual.rejected,{status:400,code:'bad_request'});
      assert.deepEqual(row.actual.pages.map(page=>page.status),[200,200,200]);
      assert.deepEqual(row.actual.pages.map(page=>page.total),[3,3,3]);
      assert.deepEqual(row.actual.pages.map(page=>page.ids.length),[2,1,0]);
      const seen = row.actual.pages.flatMap(page=>page.ids);
      assert.deepEqual(seen.toSorted(),added.toSorted());
      assert.ok(!seen.includes(other.id));
    });

  await goal('http-workflow-history-reconstructs-saved-definitions-across-pages',
    'apps/engine/src/http/routes/workflow-versions.ts:36-56; apps/engine/src/http/openapi.ts:30-38',
    'Offset pages retain all four revisions newest first and their original definitions; negative offset returns 400 bad_request.',async row=>{
      const slug = 'count-synthetic-inventory';
      const workflow = await create(slug);
      for (const revision of [2,3,4]) await update(workflow.id,slug,revision);
      const path = route+'/'+workflow.id+'/history?limit=2';
      const invalid = await api(path+'&offset=-1',author);
      const replies = [];
      for (const offset of [0,2,4]) replies.push(await api(path+'&offset='+offset,reader));
      row.actual = {workflowId:workflow.id,rejected:statusCode(invalid),pages:replies.map(reply=>({
        ...statusCode(reply),total:reply.result?.total,versions:reply.result?.items?.map(item=>({
          number:item.version,workflowId:item.workflow_id,expression:item.dag?.steps?.[0]?.expression,
        })),
      }))};
      assert.deepEqual(row.actual.rejected,{status:400,code:'bad_request'});
      assert.deepEqual(row.actual.pages.map(page=>page.status),[200,200,200]);
      assert.deepEqual(row.actual.pages.map(page=>page.total),[4,4,4]);
      assert.deepEqual(row.actual.pages.map(page=>page.versions.length),[2,2,0]);
      assert.deepEqual(row.actual.pages.flatMap(page=>page.versions),[4,3,2,1].map(number=>({
        number,workflowId:workflow.id,expression:'return '+number+';',
      })));
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
