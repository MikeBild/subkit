// Starts the local synthetic service of qa/lib/local-fixture.mjs for this launcher.
// Usage: node fixture.mjs <port> <log> <token-file>
import { readFileSync } from 'node:fs';
import { startLocalFixture } from '../../lib/local-fixture.mjs';

const [port, log, tokenFile] = process.argv.slice(2);
await startLocalFixture({ hosts: ['127.0.0.1', '127.0.0.2', '::1'], port: Number(port), log,
  token: readFileSync(tokenFile, 'utf8').trim() });
console.log('fixture ready');
