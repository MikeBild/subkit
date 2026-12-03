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
  report.http.push({ at: now(), path: new URL(path,base).pathname, method, status: response.status,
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
  const savedFile = async (name, text) => {
    const made = await upload(name, 'text/plain', text);
    assert.equal(made.status, 201);
    return (await reopen(made.result.id)).attachment.file_id;
  };

  await goal('files-cursor-walks-inventory-with-stable-total',
    'apps/engine/src/api/operations/files.ts:65-85; apps/engine/src/api/files-schemas.ts:197-211',
    'Newest-first cursor pages return each uploaded file once and keep the overall total constant.', async row => {
      const firstId = await savedFile('Cursor first.txt', 'Synthetic initial inventory file.');
      const secondId = await savedFile('Cursor second.txt', 'Synthetic second cursor fixture.');
      const whole = await ok(files, reader);
      const page = await ok(files + '?limit=1', reader);
      assert.ok(page.next_cursor);
      const next = await ok(files + '?limit=1&cursor=' + encodeURIComponent(page.next_cursor), reader);
      const ids = data => data.items.map(file => file.id);
      row.actual = { whole: ids(whole), first: ids(page), second: ids(next), totals: [whole.total, page.total, next.total], lastCursor: next.next_cursor };
      assert.deepEqual(ids(whole), [secondId, firstId]);
      assert.deepEqual([...ids(page), ...ids(next)], ids(whole));
      assert.deepEqual(row.actual.totals, [2, 2, 2]);
      assert.equal(next.next_cursor, null);
    });

  await goal('files-stats-reconcile-status-and-size-counts',
    'apps/engine/src/api/operations/files.ts:89-101; apps/engine/src/api/files-schemas.ts:182-190',
    'Two distinct uploads increase the stats total by two, and both status and size groups account for every file.', async row => {
      const before = await ok(files + '/stats', reader);
      const firstId = await savedFile('Stats small.txt', 'Short synthetic file.');
      const secondId = await savedFile('Stats larger.txt', 'Larger synthetic inventory row.\n'.repeat(120));
      const actual = await ok(files + '/stats', reader);
      const listing = await ok(files, reader);
      const sum = groups => Object.values(groups).reduce((total, n) => total+n,0);
      row.actual = { before, actual, inventoryTotal: listing.total, ids: listing.items.map(item=>item.id) };
      assert.notEqual(firstId, secondId);
      assert.ok(row.actual.ids.includes(firstId) && row.actual.ids.includes(secondId));
      assert.equal(actual.total, before.total+2);
      assert.equal(actual.total, listing.total);
      assert.equal(sum(actual.by_status), actual.total);
      assert.equal(sum(actual.by_size_bucket), actual.total);
    });
} catch(error) { report.setup_error=String(error.message).slice(0,500); }
finally {
  report.finished=now();
  report.verdict_before_log_check=report.attempts.some(row=>row.status==='failed')?'failed':
    report.attempts.length===2&&report.attempts.every(row=>row.status==='passed')?'passed':'inconclusive';
  writeFileSync(env.QA_RESULTS+'/attempt.json', JSON.stringify(report,null,2)+'\n');
}
