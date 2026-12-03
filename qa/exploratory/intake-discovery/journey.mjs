import { spawnSync } from "node:child_process";
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const env = process.env;
const base = env.QA_BASE;
assert.equal(new URL(base).hostname, '127.0.0.1');
const now = () => new Date().toISOString();
const report = { started: now(), surface: 'HTTP', http: [], attempts: [] };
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

  await goal('intake-http-filters-notes-and-source-captures-by-origin',
    'apps/engine/src/api/operations/intake.ts:61-70,339-353',
    'The note origin lists the note only and the capture origin lists the source capture only. Both original snapshots remain readable.', async row => {
      const note = await post(baseBody('Synthetic note', 'Note body'));
      const capture = await post({ ...baseBody('Synthetic source', 'Source body'),
        source_url: 'https://fixture.example.test/source' });
      assert.equal(note.status, 201);
      assert.equal(capture.status, 201);
      const notes = (await ok(route + '?origin=note', reader)).items.map(item => item.id);
      const captures = (await ok(route + '?origin=capture', reader)).items.map(item => item.id);
      const originalNote = (await reopen(note.result.id)).original_snapshot;
      const originalCapture = (await reopen(capture.result.id)).original_snapshot;
      row.actual = { notes, captures, originalNote, originalCapture };
      assert.deepEqual(notes, [note.result.id]);
      assert.deepEqual(captures, [capture.result.id]);
      assert.equal(originalNote.origin, 'note');
      assert.equal(originalCapture.origin, 'capture');
      assert.equal(originalCapture.source_url, 'https://fixture.example.test/source');
    });

  await goal('intake-cli-collected-list-drops-discarded-item',
    'apps/engine/src/http/reference/use-subkit-from-a-coding-agent.en.md:103-104; apps/subkit/src/commands/intake.ts:54-82',
    'The CLI list shows both collected items before discarding one, then only its collected sibling. Independent HTTP confirms both records and their separate states.', async row => {
      const category = 'synthetic-list-scope';
      const make = title => post({ ...baseBody(title, 'Synthetic list fixture'), category });
      const firstItem = await make('Discard this item');
      const sibling = await make('Keep this item');
      assert.equal(firstItem.status, 201);
      assert.equal(sibling.status, 201);
      const list = () => {
        const args = ['intake', 'list', '--category', category, '--json'];
        const reply = spawnSync(env.QA_SIGNED_CLI, args, { encoding: 'utf8', timeout: 15000,
          env: { PATH: env.PATH, HOME: env.QA_RUNTIME + '/home', SUBKIT_ENGINE_URL: base,
            SUBKIT_API_KEY: first.key, NO_UPDATE_CHECK: '1', NO_COLOR: '1' } });
        assert.ifError(reply.error);
        report.cli_list_count = (report.cli_list_count ?? 0) + 1;
        assert.equal(reply.status, 0, 'Signed CLI list exit');
        return JSON.parse(reply.stdout);
      };
      const before = list();
      const id = firstItem.result.id;
      const updated = await api(route + '/' + id, { method: 'PATCH', key: first.key,
        body: { expected_version: firstItem.result.version, state: 'discarded' } });
      const after = list();
      const discarded = await reopen(id);
      const remaining = await reopen(sibling.result.id);
      row.actual = { before, after, updated: status(updated), discarded: discarded.state, remaining: remaining.state };
      assert.equal(updated.status, 200);
      assert.deepEqual(before.items.map(item => item.id).sort(), [id, remaining.id].sort());
      assert.deepEqual(after.items.map(item => item.id), [remaining.id]);
      assert.equal(discarded.state, 'discarded');
      assert.equal(remaining.state, 'collected');
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
