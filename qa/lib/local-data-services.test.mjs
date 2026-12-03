// Unit tests of the synthetic local data services of QA-9 J4 (qa/lib/local-data-services.mjs).
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { startLoopbackService } from './local-connectors.mjs';
import { normalizeSftpPath, pgAnswerFor, s3Handler, splitPgMessages, sshFingerprint, startPostgresService, startSftpService } from './local-data-services.mjs';

const hasSsh2 = await import('ssh2').then(() => true, () => false);
const ED25519 = 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIO7VxZRSh4BUPP5mvD4wtuWLjyKqS153MIuTb4CXB7MX qa';

test('sshFingerprint equals what ssh-keygen -lf prints', () => {
  const dir = mkdtempSync(join(tmpdir(), 'qa-fp-'));
  try {
    writeFileSync(join(dir, 'k.pub'), ED25519 + '\n');
    const keygen = execFileSync('ssh-keygen', ['-lf', join(dir, 'k.pub')], { encoding: 'utf8' }).split(' ')[1];
    assert.match(keygen, /^SHA256:/);
    assert.equal(sshFingerprint(ED25519), keygen);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('sshFingerprint refuses a line whose blob does not carry its type', () => {
  assert.throws(() => sshFingerprint(ED25519.replace('ssh-ed25519', 'ssh-rsa')));
  assert.throws(() => sshFingerprint('not a key'));
});

test('normalizeSftpPath resolves dots and keeps paths inside the root', () => {
  assert.equal(normalizeSftpPath('/qa/x/./y/../z'), '/qa/x/z');
  assert.equal(normalizeSftpPath('.'), '/');
  assert.equal(normalizeSftpPath(''), '/');
  assert.equal(normalizeSftpPath('../../etc'), '/etc');
  assert.equal(normalizeSftpPath('qa//x/'), '/qa/x');
});

test('pgAnswerFor answers a literal SELECT with its integer and name, everything else with the fixture row', () => {
  assert.deepEqual(pgAnswerFor('SELECT 1 as ok', 'm'), { column: 'ok', oid: 23, value: '1' });
  assert.deepEqual(pgAnswerFor('select 1;', 'm'), { column: '?column?', oid: 23, value: '1' });
  assert.deepEqual(pgAnswerFor('SELECT 42 "answer"', 'm'), { column: 'answer', oid: 23, value: '42' });
  assert.deepEqual(pgAnswerFor('SELECT version()', 'm'), { column: 'qa_fixture', oid: 25, value: 'm' });
  assert.deepEqual(pgAnswerFor('SELECT 1 FROM t', 'm'), { column: 'qa_fixture', oid: 25, value: 'm' });
});

const startup = params => {
  const body = Buffer.concat([...Object.entries(params).flatMap(([k, v]) => [Buffer.from(k + '\0'), Buffer.from(v + '\0')]), Buffer.from([0])]);
  const head = Buffer.alloc(8); head.writeInt32BE(body.length + 8, 0); head.writeInt32BE(196608, 4);
  return Buffer.concat([head, body]);
};
const ssl = () => { const b = Buffer.alloc(8); b.writeInt32BE(8, 0); b.writeInt32BE(80877103, 4); return b; };
const typed = (type, body) => { const h = Buffer.alloc(5); h.write(type, 0, 'latin1'); h.writeInt32BE(body.length + 4, 1); return Buffer.concat([h, body]); };

test('splitPgMessages splits startup, SSL request and typed messages and keeps partial ones', () => {
  const q = typed('Q', Buffer.from('SELECT 1\0'));
  const all = Buffer.concat([ssl(), startup({ user: 'u', database: 'd' }), q]);
  const first = splitPgMessages(all.subarray(0, all.length - 3), false);
  assert.deepEqual(first.messages.map(m => m.type === 'startup' ? m.code : m.type), [80877103, 196608]);
  assert.equal(first.started, true);
  assert.equal(first.rest.length, q.length - 3);
  const second = splitPgMessages(Buffer.concat([first.rest, all.subarray(all.length - 3)]), first.started);
  assert.deepEqual(second.messages.map(m => m.type), ['Q']);
  assert.equal(second.messages[0].body.toString(), 'SELECT 1\0');
  assert.equal(second.rest.length, 0);
});

/** A raw protocol client: send buffers, collect the server's typed messages until ReadyForQuery. */
async function pgConversation(port, sends) {
  const socket = net.connect(port, '127.0.0.1');
  await new Promise(resolve => socket.once('connect', resolve));
  let data = Buffer.alloc(0);
  socket.on('data', chunk => { data = Buffer.concat([data, chunk]); });
  const replies = [];
  for (const send of sends) {
    const before = data.length;
    socket.write(send.bytes);
    for (let i = 0; i < 100 && !(send.untilByte ? data.length > before : data.includes(Buffer.from('Z\0\0\0\x05I'), before)); i++)
      await new Promise(resolve => setTimeout(resolve, 10));
    replies.push(data.subarray(before));
  }
  socket.end(typed('X', Buffer.alloc(0)));
  return replies;
}
const types = buffer => splitPgMessages(buffer, true).messages.map(m => m.type).join('');

test('the PostgreSQL fixture declines TLS, trusts the startup, answers simple and extended queries and logs them', async t => {
  const pg = await startPostgresService('127.0.0.1', { answer: 'qa-answer' });
  t.after(() => pg.close());
  const parse = typed('P', Buffer.from('\0SELECT 1 as ok\0\0\0'));
  const bind = typed('B', Buffer.from('\0\0\0\0\0\0\0\0'));
  const describe = typed('D', Buffer.from('P\0'));
  const execute = typed('E', Buffer.from('\0\0\0\0\0'));
  const sync = typed('S', Buffer.alloc(0));
  const [tls, ready, simple, extended] = await pgConversation(pg.port, [
    { bytes: ssl(), untilByte: true }, { bytes: startup({ user: 'qa_user', database: 'qa_db' }) },
    { bytes: typed('Q', Buffer.from('SELECT version()\0')) }, { bytes: Buffer.concat([parse, bind, describe, execute, sync]) }]);
  assert.equal(tls.toString(), 'N');
  assert.equal(types(ready).at(0), 'R');
  assert.equal(ready.readInt32BE(5), 0, 'AuthenticationOk');
  assert.equal(types(ready).at(-1), 'Z');
  assert.equal(types(simple), 'TDCZ');
  assert.ok(simple.includes(Buffer.from('qa-answer')));
  assert.equal(types(extended), '12TDCZ');
  const row = splitPgMessages(extended, true).messages.find(m => m.type === 'D').body;
  assert.equal(row.toString('utf8', 6), '1');
  await new Promise(resolve => setTimeout(resolve, 50));
  assert.deepEqual(pg.log.map(e => e.event), ['ssl_request', 'startup', 'query', 'query', 'terminate']);
  assert.deepEqual([pg.log[1].user, pg.log[1].database], ['qa_user', 'qa_db']);
  assert.deepEqual(pg.log.filter(e => e.event === 'query').map(e => [e.protocol, e.query]), [['simple', 'SELECT version()'], ['extended', 'SELECT 1 as ok']]);
});

test('the S3 fixture lists only its bucket for the right SigV4 access key', async t => {
  const s3 = await startLoopbackService('127.0.0.1', s3Handler({ bucket: 'qa-b', accessKeyId: 'QAKEY', objects: { 'm/a.txt': 'hello' } }));
  t.after(() => s3.close());
  const signed = key => ({ authorization: `AWS4-HMAC-SHA256 Credential=${key}/20260101/us-east-1/s3/aws4_request, SignedHeaders=host, Signature=00` });
  const list = await fetch(`${s3.origin}/qa-b/?list-type=2&prefix=m/`, { headers: signed('QAKEY') });
  assert.equal(list.status, 200);
  const xml = await list.text();
  assert.match(xml, /<Name>qa-b<\/Name>/);
  assert.match(xml, /<Key>m\/a.txt<\/Key>/);
  assert.match(xml, /<KeyCount>1<\/KeyCount>/);
  assert.equal((await fetch(`${s3.origin}/qa-b/m/a.txt`, { headers: signed('QAKEY') }).then(r => r.text())), 'hello');
  assert.equal((await fetch(`${s3.origin}/qa-b/`, { headers: signed('OTHER') })).status, 403);
  assert.equal((await fetch(`${s3.origin}/qa-b/`)).status, 403);
  assert.equal((await fetch(`${s3.origin}/other/`, { headers: signed('QAKEY') })).status, 404);
  assert.equal((await fetch(`${s3.origin}/qa-b/missing`, { headers: signed('QAKEY') })).status, 404);
  assert.deepEqual(s3.requests.map(r => r.sigv4_access_key ?? null), ['QAKEY', 'QAKEY', 'OTHER', null, 'QAKEY', 'QAKEY']);
  assert.equal(s3.requests[0].query, '?list-type=2&prefix=m/');
});

test('the SFTP fixture signs in one user, lists its folder and logs every step', { skip: !hasSsh2 && 'qa/node_modules has no ssh2 (npm ci --prefix qa)' }, async t => {
  const { default: ssh2 } = await import('ssh2');
  const sftp = await startSftpService('127.0.0.2', { username: 'qa', password: 'pw', files: { '/qa/m/a.txt': 'hi' } });
  t.after(() => sftp.close());
  const connect = password => new Promise((resolve, reject) => {
    const client = new ssh2.Client();
    let presented = null;
    client.on('ready', () => resolve({ client, presented })).on('error', reject)
      .connect({ host: '127.0.0.2', port: sftp.port, username: 'qa', password,
        hostVerifier: key => { presented = 'SHA256:' + createHash('sha256').update(key).digest('base64').replace(/=+$/, ''); return true; } });
  });
  await assert.rejects(connect('wrong'));
  const { client, presented } = await connect('pw');
  t.after(() => client.end());
  assert.equal(presented, sftp.hostKeyFingerprint);
  const session = await new Promise((resolve, reject) => client.sftp((e, s) => e ? reject(e) : resolve(s)));
  const names = await new Promise((resolve, reject) => session.readdir('/qa/m', (e, l) => e ? reject(e) : resolve(l.map(x => x.filename))));
  assert.deepEqual(names, ['a.txt']);
  const text = await new Promise((resolve, reject) => session.readFile('/qa/m/a.txt', (e, d) => e ? reject(e) : resolve(String(d))));
  assert.equal(text, 'hi');
  const auth = sftp.log.filter(e => e.event === 'auth' && e.method === 'password');
  assert.deepEqual(auth.map(e => e.accepted), [false, true]);
  assert.ok(sftp.log.some(e => e.op === 'OPENDIR' && e.path === '/qa/m'));
  assert.ok(sftp.log.some(e => e.op === 'OPEN' && e.path === '/qa/m/a.txt' && e.write === false));
});
