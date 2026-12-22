// Hosts the subject's SubKit Desktop runner bundle (the file the Desktop app forks as its utility
// process, `dist/runner.cjs`) outside Electron and plays the Desktop main process for it: it answers
// `ready` with the start configuration, signs the runner's assertions with the enrolled key and
// reports nothing about idleness. Everything the runner tells the main process is written to stdout
// as one JSON line per message, so the journey reads the runner's own states independently of the
// Engine.
//
// The runner offers its browser only on Apple Silicon macOS (the Desktop app's only browser target).
// With `"mac": true` the host reports darwin/arm64 to the bundle, like the Mac the Desktop app runs
// on; the browser tool it then spawns is the configured `browser.cli_path` (the suite's fake).
//
//   node runner-host.mjs   (first stdin line: {"runner": <bundle>, "config": {...}, "private_key": <pem>, "mac"?: true})
//   later stdin lines: {"type":"shutdown"} ends the runner like quitting the Desktop app.
import { createPrivateKey, sign } from 'node:crypto';
import { createRequire } from 'node:module';
import { createInterface } from 'node:readline';

const lines = createInterface({ input: process.stdin })[Symbol.asyncIterator]();
const setup = JSON.parse((await lines.next()).value);
const key = createPrivateKey(setup.private_key);
const listeners = [];
const emit = message => process.stdout.write(JSON.stringify(message) + '\n');
const send = message => { for (const listener of listeners) listener({ data: message }); };

function answer(message) {
  // Never echo key material; the runner's messages carry none, the host's replies stay local.
  emit({ from: 'runner', type: message.type, ...(message.type === 'state' ? { state: message.state } : {}),
    ...(message.type === 'problem' ? { problem: message.problem } : {}) });
  if (message.type === 'ready') send({ type: 'start', config: setup.config });
  else if (message.type === 'sign_assertion')
    send({ type: 'signed', request_id: message.request_id,
      signature: sign(null, Buffer.from(message.assertion, 'utf8'), key).toString('base64url') });
  else if (message.type === 'idle_query') send({ type: 'idle', request_id: message.request_id, seconds: null });
}

process.parentPort = {
  postMessage: message => queueMicrotask(() => answer(message)),
  on: (_event, listener) => listeners.push(listener),
};
if (setup.mac === true) {
  Object.defineProperty(process, 'platform', { value: 'darwin' });
  Object.defineProperty(process, 'arch', { value: 'arm64' });
}
createRequire(import.meta.url)(setup.runner);

for await (const line of lines) {
  const message = JSON.parse(line);
  if (message.type === 'shutdown') {
    emit({ from: 'host', type: 'shutdown' });
    send({ type: 'shutdown' });
    setTimeout(() => process.exit(0), 3000).unref();
  }
}
