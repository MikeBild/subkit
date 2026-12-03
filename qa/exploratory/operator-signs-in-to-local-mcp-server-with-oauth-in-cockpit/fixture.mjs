// Starts the local synthetic MCP server of qa/lib/local-fixture.mjs (on 127.0.0.1, 127.0.0.2 and ::1)
// together with the local OAuth authorization server of qa/lib/local-oauth.mjs on
// http://localhost:<oauth-port> for this launcher. Both write into the same JSONL log.
// Usage: node fixture.mjs <port> <oauth-port> <log> <token-file> <access-ttl-seconds>
import { readFileSync } from 'node:fs';
import { startLocalFixture } from '../../lib/local-fixture.mjs';
import { startLocalOAuth } from '../../lib/local-oauth.mjs';

const [port, oauthPort, log, tokenFile, ttl] = process.argv.slice(2);
const oauth = await startLocalOAuth({ hosts: ['127.0.0.1', '::1'], port: Number(oauthPort), log, accessTtlSeconds: Number(ttl) });
await startLocalFixture({ hosts: ['127.0.0.1', '127.0.0.2', '::1'], port: Number(port), log,
  token: readFileSync(tokenFile, 'utf8').trim(), oauth });
console.log('fixture ready ' + oauth.issuer);
