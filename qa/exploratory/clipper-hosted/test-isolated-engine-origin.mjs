import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { createServer } from 'node:http';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';
import { isolatedEngineOrigin } from './isolated-engine-origin.mjs';

const scratch = await mkdtemp(join(tmpdir(), 'clipper-origin-'));
const backend = createServer((request, response) => response.end('Synthetic Engine health fixture'));
const canary = createServer();
const listen = (server, host) => new Promise(resolve => server.listen(0, host, resolve));
const close = server => new Promise(resolve => server.close(resolve));
const reaches = port => new Promise(resolve => {
  const socket = connect(port, '::1');
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => resolve(false));
});
let fixture, browser;
try {
  await listen(backend, '127.0.0.1');
  const upstream = 'http://127.0.0.1:' + backend.address().port;
  assert.equal(await reaches(backend.address().port), false, 'IPv4 upstream must not be reachable on ::1');
  await listen(canary, '::1');
  await assert.rejects(isolatedEngineOrigin(scratch, upstream), /shared with another listener/);
  await close(canary);
  fixture = await isolatedEngineOrigin(scratch, upstream);
  browser = await chromium.launch({
    executablePath: process.env.QA_CHROMIUM_EXECUTABLE || '/usr/bin/chromium',
    ...fixture.browser,
  });
  const page = await browser.newPage();
  assert.equal((await page.goto(fixture.origin + '/ready')).status(), 200);
  assert.equal(await page.locator('body').innerText(), 'Synthetic Engine health fixture');
  await assert.rejects(page.goto(fixture.origin.replace('clipper-qa-', 'wrong-')), /ERR_NAME_NOT_RESOLVED/);
  await listen(canary, '::1');
  assert.throws(() => fixture.verify(), /only its HTTPS listener/);
  await close(canary);
  const listeners = fixture.verify();
  console.log(JSON.stringify({
    status: 'passed', browser: browser.version(), httpsStatus: 200,
    upstream: 'synthetic health HTTP backend', listeners,
    negativeControls: ['IPv4 backend unreachable on IPv6', 'pre-existing IPv6 service rejected',
      'foreign hostname unresolved', 'additional IPv6 service invalidates isolation'],
    certificateErrorsIgnored: false, extensionLoaded: false, permissionGranted: false,
  }, null, 2));
} finally {
  await browser?.close();
  await fixture?.close();
  await close(canary);
  await close(backend);
  await rm(scratch, { recursive: true, force: true });
}
