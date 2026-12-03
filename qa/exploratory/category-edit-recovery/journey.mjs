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
  const metadata = rec => ({purpose:rec.purpose,purpose_source:rec.purpose_source,aliases:rec.aliases,revision:rec.revision,total:rec.total});
  const edit=(from,to,src,dst,body)=>api(categories+'/'+from+'/rename',{key:ownerKey,method:'POST',
    body:{to,purpose:null,aliases:[],expected_source_revision:src?.revision??null,expected_target_revision:dst?.revision??null,...body}});
  const basis='packages/cli-core/src/engine-api/openapi.json:36923-36970,75154-75217';
  const same=async(name,body)=>{const rev=await summary(name);return edit(name,name,rev,rev,body);};
  const aliases=(tag,n)=>Array.from({length:n},(_,i)=>tag+' '+(i+1));
  function cliCategory(category) {
    const args=['categories','list','--json'];
    const result=spawnSync(env.QA_SIGNED_CLI,args,{encoding:'utf8',timeout:25000,env:{PATH:env.PATH,
      HOME:env.QA_RUNTIME+'/home',SUBKIT_ENGINE_URL:base,SUBKIT_API_KEY:observer.key,NO_COLOR:'1',NO_UPDATE_CHECK:'1'}});
    report.cli.push({args,exit:result.status,stdout:result.stdout,stderr:result.stderr});
    if(result.status!==0)throw new Error('Independent signed CLI category read failed');
    report.http.push({at:now(),path:categories,method:'GET',status:200,surface:'CLI'});
    return JSON.parse(result.stdout).find(x=>x.category===category)??null;
  }

  await goal('category-alias-accepts-eighty-unicode-characters',basis,
    'An alias of 80 Unicode characters fits the OpenAPI maxLength, independently of its UTF-16 width.',async row=>{
      const name='qa-wide-alias';
      const item=await collect('Unicode fixture',name);
      const ascii='a'.repeat(80), unicode='🟦'.repeat(80);
      const control=await same(name,{aliases:[ascii],purpose:'Alias control'});
      const before=await summary(name);
      const tested=await same(name,{aliases:[unicode],purpose:'Alias control'});
      const after=await summary(name);
      const saved=await reopen(item.id);
      const cli=cliCategory(name);
      row.actual={control:status(control),tested:status(tested),message:tested.result?.message??null,
        before:metadata(before),after:metadata(after),codePoints:[...unicode].length,utf16Units:unicode.length,
        member:saved.category,cli};
      assert.equal(control.status,200);
      assert.deepEqual(before.aliases,[ascii]);
      assert.equal(saved.category,name);
      assert.equal(cli?.total,1);
      assert.equal(tested.status,200);
      assert.deepEqual(after.aliases,[unicode]);
    });

  await goal('category-merge-overflow-retains-both-categories',basis+'; apps/engine/src/workflows/catalog-view.ts:390-398',
    'Refuse a merge whose effective aliases exceed 32 with 400 bad_request, leave both groups untouched, and allow the merge after reducing the requested aliases.',async row=>{
      const from='qa-merge-overflow',to='qa-merge-control';
      const left=await collect('Left category',from),right=await collect('Right category',to);
      const seeded=await same(to,{purpose:'Destination stays',aliases:aliases('destination',31)});
      assert.equal(seeded.status,200);
      const src=await summary(from),dst=await summary(to);
      const denied=await edit(from,to,src,dst,{aliases:['one too many']});
      const leftAfter=await summary(from),rightAfter=await summary(to);
      const independent=[(await reopen(left.id)).category,(await reopen(right.id)).category];
      const accepted=await edit(from,to,leftAfter,rightAfter,{aliases:[]});
      const after=await summary(to);
      row.actual={denied:status(denied),message:denied.result?.message,independent,accepted:status(accepted),
        before:[metadata(src),metadata(dst)],afterDenial:[metadata(leftAfter),metadata(rightAfter)],
        after:metadata(after),reopened:(await reopen(left.id)).category};
      assert.deepEqual(status(denied),{http:400,code:'bad_request'});
      assert.match(denied.result.message,/32 aliases/);
      assert.deepEqual(independent,[from,to]);
      assert.deepEqual(row.actual.afterDenial,row.actual.before);
      assert.equal(accepted.status,200);
      assert.equal(after.aliases.length,32);
      assert.equal(after.total,2);
      assert.equal(row.actual.reopened,to);
    });

  await goal('category-reverse-rename-restores-original-name',basis+'; apps/engine/src/workflows/catalog-view.ts:364-386',
    'A rename can be reversed into its former name, keeping the original member ID without a duplicate.',async row=>{
      const from='qa-return-original',to='qa-return-intermediate';
      const entry=await collect('Return fixture',from);
      const firstEdit=await edit(from,to,await summary(from),null,{});
      const moved=await reopen(entry.id);
      const back=await edit(to,from,await summary(to),null,{});
      const saved=await reopen(entry.id);
      const final=await summary(from);
      const absent=(await summary(to))??null;
      row.actual={first:status(firstEdit),back:status(back),moved:moved.category,saved:saved.category,id:saved.id,total:final?.total,absent};
      assert.equal(firstEdit.status,200);
      assert.equal(moved.category,to);
      assert.equal(back.status,200);
      assert.equal(saved.id,entry.id);
      assert.equal(saved.category,from);
      assert.equal(final?.total,1);
      assert.equal(absent,null);
    });

  await goal('category-purpose-preservation-survives-rename',basis+'; apps/engine/src/workflows/catalog-view.ts:399-411',
    'Renaming with preserve_purpose keeps the existing manual purpose and ownership instead of replacing it with the request text.',async row=>{
      const from='qa-preserve-purpose',to='qa-purpose-renamed';
      const entry=await collect('Preserve fixture',from);
      const seeded=await same(from,{purpose:'Zürich · 配送'});
      const before=await summary(from);
      const moved=await edit(from,to,before,null,{purpose:'Do not substitute',preserve_purpose:true});
      const after=await summary(to);
      const saved=await reopen(entry.id);
      row.actual={seeded:status(seeded),moved:status(moved),before:metadata(before),after:metadata(after),member:saved.category};
      assert.equal(seeded.status,200);
      assert.equal(before.purpose,'Zürich · 配送');
      assert.equal(moved.status,200);
      assert.equal(after.purpose,before.purpose);
      assert.equal(after.purpose_source,'human');
      assert.equal(saved.category,to);
    });

  await goal('category-alias-normalization-collapses-equivalent-labels',basis+'; apps/engine/src/api/catalog-metadata.ts:284-294',
    'Equivalent Unicode and case spellings remain a single saved alias while a distinct label remains separate.',async row=>{
      const name='qa-alias-normalization';
      const entry=await collect('Alias normalization fixture',name);
      const changed=await same(name,{purpose:'Optional alias lookup',aliases:['  Ｒoute  ','route','Nörd','Nörd','express']});
      const after=await summary(name);
      const saved=await reopen(entry.id);
      row.actual={changed:status(changed),aliases:after.aliases,member:saved.category};
      assert.equal(changed.status,200);
      assert.deepEqual(after.aliases,['Route','Nörd','express']);
      assert.equal(saved.category,name);
    });

  await goal('category-last-member-removal-invalidates-edit',basis+'; apps/engine/src/workflows/catalog-view.ts:379-384',
    'An edit for a category whose last object moved out is refused with 409 conflict and does not recreate the empty category.',async row=>{
      const from='qa-empty-after-move',to='qa-current-member';
      const entry=await collect('Last member fixture',from);
      const initialized=await same(from,{purpose:'Original purpose'});
      const stale=await summary(from);
      const accepted=await same(from,{purpose:'Fresh purpose'});
      const snapshot=await summary(from);
      const move=await api(route+'/'+entry.id,{method:'PATCH',key:first.key,
        body:{expected_version:entry.version,category:to}});
      const refused=await edit(from,from,snapshot,snapshot,{purpose:'Must not restore empty category'});
      const saved=await reopen(entry.id);
      const beforeCount=(await summary(to))?.total;
      const old=(await summary(from))??null;
      row.actual={initialized:status(initialized),positive:status(accepted),stale:metadata(stale),
        snapshot:metadata(snapshot),move:status(move),refused:status(refused),message:refused.result?.message,saved:saved.category,beforeCount,old};
      assert.equal(initialized.status,200);
      assert.equal(accepted.status,200);
      assert.equal(snapshot.purpose,'Fresh purpose');
      assert.equal(move.status,200);
      assert.deepEqual(status(refused),{http:409,code:'conflict'});
      assert.match(refused.result.message,/no longer has catalog objects/);
      assert.equal(saved.category,to);
      assert.equal(beforeCount,1);
      assert.equal(old,null);
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===6&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
