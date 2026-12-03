import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'CLI and independent HTTP', http: [], attempts: [] };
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
  const slug='qa-production-vault';
  const endpoints='/v1/connectors';
  const create=environment=>ok(endpoints,{...author,method:'POST',body:{
    slug,name:'Synthetic Vault connector',driver:'http',environment,auth_type:'header',
    base_url:'https://fixture.example.test',config:{}}},201);
  const dev=await create('dev'), prod=await create('prod');
  const meta=async id=>{
    const x=await api(endpoints+'/'+id+'/credential',reader);
    return {status:x.status,mode:x.result?.mode,environment:x.result?.environment,code:x.result?.code};
  };
  const pair=async()=>({dev:await meta(dev.id),prod:await meta(prod.id)});
  const attach=name=>{
    const fixture='qa-synthetic-value';
    const x=spawnSync(env.QA_CLI,['vault','attach',name,'--env','prod','--mode','header','--skip-checks','--json'],
      {input:'X-QA-Fixture='+fixture+'\n',encoding:'utf8',timeout:20000,
      env:{PATH:env.PATH,HOME:env.HOME,SUBKIT_ENGINE_URL:base,SUBKIT_API_KEY:authorKey,NO_COLOR:'1',NO_UPDATE_CHECK:'1'}});
    return {status:x.status,out:String(x.stdout??'').replaceAll(fixture,'[fixture]'),
      error:String(x.stderr??'').replaceAll(fixture,'[fixture]')};
  };
  await goal('vault-production-attach-http-readback',
    'apps/engine/src/http/reference/reference-vault.en.md:20-25,99; release retest priority 2',
    'Attach to the production connector and leave development metadata unchanged.',async row=>{
      const before=await pair(), cli=attach(slug), after=await pair();
      row.actual={before,cli,after};
      assert.equal(cli.status,0);
      assert.deepEqual(after.dev,before.dev);
      assert.notDeepEqual(after.prod,before.prod);
      assert.equal(after.prod.status,200);
      assert.equal(after.prod.environment,'prod');
    });
  await goal('vault-unknown-production-slug-keeps-bindings',
    'apps/engine/src/http/reference/reference-vault.en.md:20-25,99; release retest priority 2',
    'Reject an unknown connector slug and leave both bindings unchanged.',async row=>{
      const before=await pair(), cli=attach('qa-no-such-connector'), after=await pair();
      row.actual={before,cli,after};
      assert.notEqual(cli.status,0);
      assert.match(JSON.parse(cli.out).error,/no prod connector with slug 'qa-no-such-connector'/);
      assert.deepEqual(after,before);
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
