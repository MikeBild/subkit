import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'Streamable HTTP MCP and independent Engine HTTP', http: [], attempts: [] };
import { Client } from '../mcp-member-task/client.mjs';
const wire = [];
report.mcp = wire;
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
  report.http.push({ at: now(), path, method, status: response.status,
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
const route = '/v1/connector-templates/';
const fields = ['slug','title','category','tags','difficulty','intent_keywords','derived_from_skill','version','deprecated'];
const pick = (value, keys) => Object.fromEntries(keys.map(key=>[key,value[key]]));
const workflowIds = value => (value.items ?? value).map(row=>row.id).sort();
async function goal(id, contract, expected, check) {
  const row = {id,contract,expected,status:'inconclusive'};
  report.attempts.push(row);
  try { await check(row); row.status='passed'; }
  catch(error) { row.error=String(error.message).slice(0,800); row.status=error.name==='AssertionError'?'failed':'inconclusive'; }
}
try {
  const local=await api('/v1/identity/local-session',{method:'POST',headers:{
    'x-subkit-launch-secret':readFileSync(env.QA_LOCAL_LAUNCH,'utf8').trim(),
  },body:{device_id:randomUUID(),device_label:'Synthetic MCP recipe discovery',owner:{name:'Fixture owner'}}});
  assert.equal(local.status,200);
  cookie=local.response.headers.getSetCookie()[0].split(';')[0];
  prefix='/cockpit/i/'+local.result.installation_id+'/api';
  csrf=(await ok(prefix+'/v1/cockpit/bootstrap',{session:true})).csrf_token;
  const caller=await identity('recipe-caller');
  const reader=await identity('catalog-reader');
  assert.notEqual(caller.id, reader.id);
  const client=new Client(base,'recipe operator',caller.key,wire);
  await client.initialize();
  await client.refresh();
  const member={key:reader.key};
  const catalog=await ok(route+'cloudflare/recipes',member);
  const neighbor=await ok(route+'jina-reader/recipes',member);
  await goal('mcp-operator-ranks-exact-template-recipe-roster-without-workflow-bodies',
    'apps/engine/src/knowledge/seeds/mcp-tool-catalog.md:95-96; apps/engine/src/mcp/tools/recipes.ts:9-12',
    'The released list tool returns only the selected template recipes and their metadata, with no workflow bodies.',async row=>{
    const reply=await client.call('list_recipes',{template_slug:'cloudflare'},{includeProtocolStatus:true});
    const value=reply.data??reply;
    row.actual={mcp:value,http:catalog.recipes.map(r=>pick(r,fields)),neighbor:neighbor.recipes.map(r=>r.slug)};
    assert.equal(reply.protocol_error,false);
    assert.equal(value.template_slug,'cloudflare');
    assert.equal(value.template_name,catalog.template_name);
    assert.ok(row.actual.http.length>=2 && row.actual.neighbor.length>0);
    assert.deepEqual(value.recipes,row.actual.http);
    assert.ok(value.recipes.every(r=>!Object.hasOwn(r,'workflow')));
    assert.equal(value.recipes.some(r=>row.actual.neighbor.includes(r.slug)),false);
  });
  await goal('mcp-operator-recover-unknown-recipe-and-inspect-exact-step-shape',
    'apps/engine/src/knowledge/seeds/mcp-tool-catalog.md:95-96; apps/engine/src/conversations/tools/inspect-recipe.ts:40-49,69-81',
    'An unknown recipe yields connector_recipe_unknown with exact available alternatives. A valid alternative returns prerequisites and step shape, and neither inspection creates a workflow.',async row=>{
    const before=workflowIds(await ok('/v1/workflows',member));
    const missing=await client.call('inspect_recipe',{template_slug:'cloudflare',recipe_slug:'synthetic-unknown-recipe'},
      {includeProtocolStatus:true});
    const exact=await client.call('inspect_recipe',{template_slug:'cloudflare',recipe_slug:'list-dns-records'},
      {includeProtocolStatus:true});
    const independent=await ok(route+'cloudflare/recipes/list-dns-records',member);
    const after=workflowIds(await ok('/v1/workflows',member));
    const value=exact.data??exact;
    row.actual={missing,exact:value,before,after,oracle:{title:independent.title,
      prerequisites:independent.prerequisites,step:independent.workflow.steps[0]}};
    assert.equal(missing.error_code,'connector_recipe_unknown');
    assert.equal(missing.protocol_error,true);
    assert.deepEqual(missing.details.available_recipes,catalog.recipes.map(r=>r.slug));
    assert.equal(exact.protocol_error,false);
    assert.deepEqual(pick(value,['title','description','prerequisites','sample_input','expected_output_preview']),
      pick(independent,['title','description','prerequisites','sample_input','expected_output_preview']));
    assert.equal(value.template_slug,'cloudflare');
    assert.equal(value.recipe_slug,'list-dns-records');
    assert.equal(value.step_count,independent.workflow.steps.length);
    assert.deepEqual(value.step_summary.map(({id,kind})=>({id,kind})),
      independent.workflow.steps.map(({id,kind})=>({id,kind})));
    const step=independent.workflow.steps[0];
    assert.equal(value.step_summary[0].notes,step.method+' '+(step.path??step.url)+'; paginated');
    assert.equal(Object.hasOwn(value,'workflow'),false);
    assert.deepEqual(after,before);
  });
} catch(error) {report.setup_error=String(error.message).slice(0,800);}
finally {
  report.http.push(...wire.map(rec=>({at:rec.observedAt,method:'POST',path:'/mcp',status:rec.http,traceId:rec.traceId})));
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
