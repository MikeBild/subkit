// Synthetic local data services for QA-9 journey J4 (SubKit 13.3.0, "Connect local services": S3,
// SFTP and PostgreSQL on loopback). The SFTP server uses the `ssh2` package of qa/package.json
// (`npm ci --prefix qa`, as the bulk runner does). Each one logs what it receives before it answers; that log is the
// independent channel of the journey. Nothing here talks to a real account or a real database.
import { createHash } from 'node:crypto';
import net from 'node:net';
import { now } from './local-connectors.mjs';

const xmlEscape = s => String(s).replace(/[<>&'"]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', "'": '&apos;', '"': '&quot;' })[c]);

/** An S3-compatible bucket endpoint (path style) for `startLoopbackService`: `bucket` holds the given
 * `objects` ({key: text}). Answers ListObjectsV2 / ListObjects, HeadBucket, GetBucketLocation,
 * HeadObject and GetObject; anything else gets the S3 error `NotImplemented`. Requests without a
 * SigV4 signature for `accessKeyId` get `AccessDenied`. */
export const s3Handler = ({ bucket, accessKeyId, objects = {} }) => request => {
  const url = new URL(request.url, 'http://fixture.invalid');
  const xml = (status, text) => ({ status, text: '<?xml version="1.0" encoding="UTF-8"?>\n' + text, headers: { 'content-type': 'application/xml' } });
  const error = (status, code) => xml(status, `<Error><Code>${code}</Code><Message>${code}</Message><BucketName>${xmlEscape(bucket)}</BucketName></Error>`);
  const auth = String(request.headers.authorization ?? '');
  if (!new RegExp(`^AWS4-HMAC-SHA256 .*Credential=${accessKeyId}/`).test(auth)) return error(403, 'AccessDenied');
  const [, name, ...rest] = url.pathname.split('/');
  const key = decodeURIComponent(rest.join('/'));
  if (name !== bucket) return error(404, 'NoSuchBucket');
  if (!key) {
    if (request.method === 'HEAD') return { status: 200, headers: { 'x-amz-bucket-region': 'us-east-1' } };
    if (url.searchParams.has('location')) return xml(200, '<LocationConstraint xmlns="http://s3.amazonaws.com/doc/2006-03-01/"></LocationConstraint>');
    if (request.method !== 'GET') return error(501, 'NotImplemented');
    const prefix = url.searchParams.get('prefix') ?? '';
    const keys = Object.keys(objects).filter(k => k.startsWith(prefix)).sort();
    const contents = keys.map(k => `<Contents><Key>${xmlEscape(k)}</Key><LastModified>2026-01-01T00:00:00.000Z</LastModified>` +
      `<ETag>"${createHash('md5').update(objects[k]).digest('hex')}"</ETag><Size>${Buffer.byteLength(objects[k])}</Size><StorageClass>STANDARD</StorageClass></Contents>`).join('');
    return xml(200, `<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Name>${xmlEscape(bucket)}</Name>` +
      `<Prefix>${xmlEscape(prefix)}</Prefix><KeyCount>${keys.length}</KeyCount><MaxKeys>1000</MaxKeys><IsTruncated>false</IsTruncated>${contents}</ListBucketResult>`);
  }
  if (!(key in objects)) return error(404, 'NoSuchKey');
  if (request.method === 'HEAD') return { status: 200, headers: { 'content-length': String(Buffer.byteLength(objects[key])), 'content-type': 'text/plain' } };
  if (request.method === 'GET') return { status: 200, text: objects[key], headers: { 'content-type': 'text/plain' } };
  return error(501, 'NotImplemented');
};

/** The `SHA256:<base64>` fingerprint of an OpenSSH public key line (`<type> <base64 blob> [comment]`),
 * as `ssh-keygen -lf` prints it: SHA-256 of the key blob, base64 without padding. */
export function sshFingerprint(publicKeyLine) {
  const [type, blob] = String(publicKeyLine).trim().split(/\s+/);
  const bytes = Buffer.from(blob ?? '', 'base64');
  if (!type || bytes.length < 4 || bytes.toString('latin1', 4, 4 + bytes.readUInt32BE(0)) !== type) throw new Error('not an OpenSSH public key line');
  return 'SHA256:' + createHash('sha256').update(bytes).digest('base64').replace(/=+$/, '');
}

/** Resolve an SFTP path against the server's root folder `/` (no symlinks). */
export function normalizeSftpPath(path) {
  const parts = [];
  for (const part of String(path || '.').split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') parts.pop(); else parts.push(part);
  }
  return '/' + parts.join('/');
}

/** A synthetic SFTP server on `listen` (an IP literal) with a fresh Ed25519 host key. One user signs
 * in with a password. `files` ({'/folder/name': text}) defines the tree; folders are implied by the
 * paths. `log` records every sign-in attempt and every SFTP operation with its path. */
export async function startSftpService(listen, { username, password, files = {} }) {
  // Loaded here, not at the top: the pure helpers of this module work without qa/node_modules.
  const { default: ssh2 } = await import('ssh2');
  const { utils: { sftp: { STATUS_CODE, OPEN_MODE } } } = ssh2;
  const hostKey = ssh2.utils.generateKeyPairSync('ed25519');
  const log = [];
  const record = entry => log.push({ at: now(), listen, ...entry });
  const folders = new Set(['/']);
  for (const file of Object.keys(files)) {
    const parts = file.split('/').slice(1, -1);
    parts.forEach((_, i) => folders.add('/' + parts.slice(0, i + 1).join('/')));
  }
  const attrsOf = path => folders.has(path)
    ? { mode: 0o040755, uid: 0, gid: 0, size: 0, atime: 1767225600, mtime: 1767225600 }
    : path in files ? { mode: 0o100644, uid: 0, gid: 0, size: Buffer.byteLength(files[path]), atime: 1767225600, mtime: 1767225600 } : null;
  const childrenOf = dir => [...new Set([...folders, ...Object.keys(files)])]
    .filter(p => p !== dir && p.startsWith(dir === '/' ? '/' : dir + '/') && !p.slice(dir === '/' ? 1 : dir.length + 1).includes('/'));
  const clients = new Set();
  const server = new ssh2.Server({ hostKeys: [hostKey.private] }, client => {
    clients.add(client);
    client.on('close', () => clients.delete(client));
    record({ event: 'connection' });
    client.on('error', error => record({ event: 'client_error', error: String(error.message).slice(0, 200) }));
    client.on('authentication', ctx => {
      const accepted = ctx.method === 'password' && ctx.username === username && ctx.password === password;
      record({ event: 'auth', method: ctx.method, username: ctx.username, accepted });
      if (accepted) ctx.accept(); else ctx.reject(['password']);
    });
    client.on('ready', () => client.on('session', acceptSession => {
      const session = acceptSession();
      session.on('sftp', acceptSftp => {
        const sftp = acceptSftp();
        const handles = new Map();
        let next = 0;
        const op = (name, path, extra = {}) => record({ event: 'sftp', op: name, path, ...extra });
        sftp.on('REALPATH', (id, path) => { const p = normalizeSftpPath(path); op('REALPATH', p);
          sftp.name(id, [{ filename: p, longname: p, attrs: attrsOf(p) ?? attrsOf('/') }]); });
        for (const name of ['STAT', 'LSTAT']) sftp.on(name, (id, path) => { const p = normalizeSftpPath(path); op(name, p);
          const attrs = attrsOf(p); if (attrs) sftp.attrs(id, attrs); else sftp.status(id, STATUS_CODE.NO_SUCH_FILE); });
        sftp.on('OPENDIR', (id, path) => { const p = normalizeSftpPath(path); op('OPENDIR', p);
          if (!folders.has(p)) return sftp.status(id, STATUS_CODE.NO_SUCH_FILE);
          const handle = Buffer.from(String(next++)); handles.set(handle.toString(), { dir: p, done: false }); sftp.handle(id, handle); });
        sftp.on('READDIR', (id, handle) => { const h = handles.get(handle.toString()); op('READDIR', h?.dir ?? null);
          if (!h || h.done) return sftp.status(id, STATUS_CODE.EOF);
          h.done = true;
          sftp.name(id, childrenOf(h.dir).map(p => ({ filename: p.split('/').pop(), longname: p.split('/').pop(), attrs: attrsOf(p) }))); });
        sftp.on('OPEN', (id, path, flags) => { const p = normalizeSftpPath(path); op('OPEN', p, { write: Boolean(flags & OPEN_MODE.WRITE) });
          if (!(p in files) || flags & OPEN_MODE.WRITE) return sftp.status(id, flags & OPEN_MODE.WRITE ? STATUS_CODE.PERMISSION_DENIED : STATUS_CODE.NO_SUCH_FILE);
          const handle = Buffer.from(String(next++)); handles.set(handle.toString(), { file: p }); sftp.handle(id, handle); });
        sftp.on('READ', (id, handle, offset, length) => { const h = handles.get(handle.toString()); op('READ', h?.file ?? null);
          const data = h?.file ? Buffer.from(files[h.file]) : null;
          if (!data || offset >= data.length) return sftp.status(id, STATUS_CODE.EOF);
          sftp.data(id, data.subarray(offset, offset + length)); });
        sftp.on('FSTAT', (id, handle) => { const h = handles.get(handle.toString()); const p = h?.file ?? h?.dir; op('FSTAT', p ?? null);
          const attrs = p ? attrsOf(p) : null; if (attrs) sftp.attrs(id, attrs); else sftp.status(id, STATUS_CODE.FAILURE); });
        sftp.on('CLOSE', (id, handle) => { op('CLOSE', null); handles.delete(handle.toString()); sftp.status(id, STATUS_CODE.OK); });
        for (const name of ['WRITE', 'REMOVE', 'RMDIR', 'MKDIR', 'RENAME', 'SETSTAT', 'FSETSTAT', 'READLINK', 'SYMLINK'])
          sftp.on(name, (id, path) => { op(name, typeof path === 'string' ? normalizeSftpPath(path) : null); sftp.status(id, STATUS_CODE.OP_UNSUPPORTED); });
      });
    }));
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, listen, resolve));
  return { port: server.address().port, log, hostKeyFingerprint: sshFingerprint(hostKey.public),
    close: () => new Promise(resolve => { for (const c of clients) c.end(); server.close(() => resolve()); }) };
}

// PostgreSQL wire protocol 3.0, just enough for a client to connect, ask a question and disconnect.
const message = (type, body = Buffer.alloc(0)) => {
  const head = Buffer.alloc(5); head.write(type, 0, 'latin1'); head.writeInt32BE(body.length + 4, 1);
  return Buffer.concat([head, body]);
};
const cstr = s => Buffer.from(String(s) + '\0');
const int16 = n => { const b = Buffer.alloc(2); b.writeInt16BE(n); return b; };
const int32 = n => { const b = Buffer.alloc(4); b.writeInt32BE(n); return b; };
const readCstr = (buffer, offset) => { const end = buffer.indexOf(0, offset); return [buffer.toString('utf8', offset, end), end + 1]; };

/** The answer of the fixture to one statement, as a real server would give it for the shapes a
 * connection check sends: `SELECT <integer> [AS name]` returns that integer (int4) under its name
 * (`?column?` without one); every other statement returns one text column `qa_fixture = <answer>`. */
export function pgAnswerFor(query, answer) {
  const literal = /^\s*select\s+(-?\d+)(?:\s+(?:as\s+)?"?([A-Za-z_][\w]*)"?)?\s*;?\s*$/i.exec(String(query));
  if (literal) return { column: literal[2] ?? '?column?', oid: 23, value: String(Number(literal[1])) };
  return { column: 'qa_fixture', oid: 25, value: answer };
}
const rowDescription = ({ column, oid }) => message('T', Buffer.concat([int16(1), cstr(column), int32(0), int16(0), int32(oid), int16(oid === 23 ? 4 : -1), int32(-1), int16(0)]));
const dataRow = ({ value }) => message('D', Buffer.concat([int16(1), int32(Buffer.byteLength(value)), Buffer.from(value)]));
const parameterCount = query => Math.max(0, ...[...String(query).matchAll(/\$(\d+)/g)].map(m => Number(m[1])));

/** Split a client byte stream into protocol messages: the first one (startup, SSL or GSS request)
 * has no type byte. Returns {messages, rest}; `started` tells whether the startup is behind us. */
export function splitPgMessages(buffer, started) {
  const messages = [];
  let offset = 0;
  for (;;) {
    if (!started) {
      if (buffer.length - offset < 8) break;
      const length = buffer.readInt32BE(offset);
      if (buffer.length - offset < length) break;
      const code = buffer.readInt32BE(offset + 4);
      messages.push({ type: 'startup', code, body: buffer.subarray(offset + 8, offset + length) });
      offset += length;
      if (code !== 80877103 && code !== 80877104) started = true;
      continue;
    }
    if (buffer.length - offset < 5) break;
    const length = buffer.readInt32BE(offset + 1);
    if (buffer.length - offset < length + 1) break;
    messages.push({ type: buffer.toString('latin1', offset, offset + 1), body: buffer.subarray(offset + 5, offset + 1 + length) });
    offset += length + 1;
  }
  return { messages, rest: buffer.subarray(offset), started };
}

/** A synthetic PostgreSQL server on `listen` (an IP literal) that trusts every user (no password),
 * declines TLS, and answers every statement with one row (see `pgAnswerFor`). `log` records each
 * connection's startup parameters and every statement it receives (simple and extended protocol). */
export async function startPostgresService(listen, { answer = 'qa-local-postgres' } = {}) {
  const log = [];
  const record = entry => log.push({ at: now(), listen, ...entry });
  const sockets = new Set();
  const server = net.createServer(socket => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    socket.on('error', () => {});
    let buffer = Buffer.alloc(0);
    let started = false;
    const statements = new Map();
    let portalQuery = null;
    let failed = false;
    socket.on('data', chunk => {
      const split = splitPgMessages(Buffer.concat([buffer, chunk]), started);
      buffer = split.rest; started = split.started;
      const out = [];
      for (const m of split.messages) {
        if (m.type === 'startup') {
          if (m.code === 80877103 || m.code === 80877104) { record({ event: m.code === 80877103 ? 'ssl_request' : 'gss_request' }); out.push(Buffer.from('N')); continue; }
          const params = {};
          for (let o = 0; o < m.body.length - 1;) { const [k, a] = readCstr(m.body, o); const [v, b] = readCstr(m.body, a); params[k] = v; o = b; }
          record({ event: 'startup', protocol: m.code, user: params.user ?? null, database: params.database ?? null, application_name: params.application_name ?? null });
          out.push(message('R', int32(0)));
          for (const [k, v] of Object.entries({ server_version: '16.4', server_encoding: 'UTF8', client_encoding: 'UTF8', DateStyle: 'ISO, MDY',
            integer_datetimes: 'on', standard_conforming_strings: 'on', TimeZone: 'UTC', IntervalStyle: 'postgres', is_superuser: 'off' }))
            out.push(message('S', Buffer.concat([cstr(k), cstr(v)])));
          out.push(message('K', Buffer.concat([int32(4242), int32(4243)])), message('Z', Buffer.from('I')));
        } else if (m.type === 'Q') {
          const [query] = readCstr(m.body, 0);
          record({ event: 'query', protocol: 'simple', query: query.slice(0, 500) });
          const a = pgAnswerFor(query, answer);
          out.push(query.trim() ? Buffer.concat([rowDescription(a), dataRow(a), message('C', cstr('SELECT 1'))]) : message('I'), message('Z', Buffer.from('I')));
        } else if (m.type === 'P') {
          const [name, a] = readCstr(m.body, 0); const [query] = readCstr(m.body, a);
          statements.set(name, query);
          record({ event: 'query', protocol: 'extended', query: query.slice(0, 500) });
          if (!failed) out.push(message('1'));
        } else if (m.type === 'B') {
          const [, a] = readCstr(m.body, 0); const [statement] = readCstr(m.body, a);
          portalQuery = statements.get(statement) ?? '';
          if (!failed) out.push(message('2'));
        } else if (m.type === 'D') {
          if (failed) continue;
          const kind = m.body.toString('latin1', 0, 1); const [name] = readCstr(m.body, 1);
          const query = kind === 'S' ? statements.get(name) ?? '' : portalQuery ?? '';
          if (kind === 'S') { const n = parameterCount(query); out.push(message('t', Buffer.concat([int16(n), ...Array.from({ length: n }, () => int32(25))]))); }
          out.push(query.trim() ? rowDescription(pgAnswerFor(query, answer)) : message('n'));
        } else if (m.type === 'E') {
          if (failed) continue;
          out.push(...(String(portalQuery ?? '').trim() ? [dataRow(pgAnswerFor(portalQuery, answer)), message('C', cstr('SELECT 1'))] : [message('I')]));
        } else if (m.type === 'C') {
          if (!failed) out.push(message('3'));
        } else if (m.type === 'S') {
          failed = false; out.push(message('Z', Buffer.from('I')));
        } else if (m.type === 'X') {
          record({ event: 'terminate' }); socket.end();
        } else if (m.type !== 'H') {
          record({ event: 'unsupported', type: m.type });
          failed = true;
          out.push(message('E', Buffer.concat([cstr('SERROR'), cstr('C0A000'), cstr('Mnot supported by the QA fixture'), Buffer.from([0])])));
        }
      }
      if (out.length && !socket.destroyed) socket.write(Buffer.concat(out));
    });
  });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, listen, resolve));
  return { port: server.address().port, log,
    close: () => new Promise(resolve => { for (const s of sockets) s.destroy(); server.close(() => resolve()); }) };
}
