import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { writeEngineRequestProof } from '../engine-request-proof.mjs';
import { mkdirSync, writeFileSync } from 'node:fs';

const { chromium } = await import(process.env.QA_PLAYWRIGHT_MODULE ?? 'playwright');

const { QA_BASE: base, QA_RUNTIME: runtime, SUBKIT_BOOTSTRAP_KEY: bootstrapToken } = process.env;
if (!base || !runtime || !bootstrapToken) {
  throw new Error('QA_BASE, QA_RUNTIME and SUBKIT_BOOTSTRAP_KEY are required');
}

assert.equal(new URL(base).hostname, '127.0.0.1', 'managed fixture must use IPv4 loopback');
async function request(path, { expected, method = 'GET', key = admin, body } = {}) {
  const response = await fetch(base + path, {
    method,
    signal: AbortSignal.timeout(20_000),
    headers: {
      ...(key ? { authorization: 'Bearer ' + key } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await response.json().catch(() => null);
  if (expected) {
    assert.ok(
      [expected].flat().includes(response.status),
      method + ' ' + path + ' returned HTTP ' + response.status + ' ' + (json?.code ?? ''),
    );
  }
  return { status: response.status, json, traceId: response.headers.get('x-trace-id') };
}

async function createUser(email, displayName) {
  const user = (
    await request('/v1/identity/users', {
      method: 'POST',
      expected: 201,
      body: { email, display_name: displayName, role: 'admin', invite: {} },
    })
  ).json;
  await request('/v1/identity/invites/redeem', {
    method: 'POST',
    expected: 200,
    key: null,
    body: { token: user.invite.plaintext_token },
  });
  return user;
}

async function issueKey(userId, name, scopes) {
  return (
    await request('/v1/identity/api-keys', {
      method: 'POST',
      expected: 201,
      body: {
        owner_kind: 'user',
        owner_id: userId,
        name,
        ...(scopes ? { scopes } : {}),
        expires_at: new Date(Date.now() + 45 * 60_000).toISOString(),
      },
    })
  ).json.plaintext_key;
}

async function openCockpit(key) {
  const context = await browser.newContext({ locale: "en-US", timezoneId: "UTC", viewport: { width: 1440, height: 960 } });
  const page = await context.newPage();
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  const form = field.locator('xpath=ancestor::form');
  const [login] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/v1/identity/login/start',
    ),
    form.locator('button[type=submit]').click(),
  ]);
  assert.equal(login.status(), 302, 'browser session starts from the released Cockpit login');
  await field.waitFor({ state: 'hidden' });
  await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
  assert.equal(
    await page.evaluate(async () => (await fetch('/v1/cockpit/bootstrap')).status),
    200,
    'Cockpit browser session is authenticated',
  );
  const skip = page.getByTestId('setup-skip');
  if (await skip.waitFor({ timeout: 4_500 }).then(() => true).catch(() => false)) {
    await skip.click();
    await skip.waitFor({ state: 'hidden' });
  }
  return page;
}


const evidence = runtime + '/evidence';
const path = '/v1/tenant/branding';
const editor = '/cockpit/settings?area=workspace';
const reference = 'apps/engine/src/http/reference/cockpit-branding.en.md';
const runId = randomUUID();
const startedAt = Date.now();
const requests = [];
const cases = [];
let admin;
let browser;
async function branding(method, key, body) {
  const receipt = await request(path, { method, key, body });
  assert.ok(receipt.traceId, 'Branding response includes an engine trace ID');
  requests.push({ method, path, status: receipt.status, execution: runId, traceId: receipt.traceId });
  return receipt;
}

const screenshot = (page, name) => page.screenshot({
  path: evidence + '/' + name + '.png', animations: 'disabled',
});
const read = async key => {
  const receipt = await branding('GET', key);
  assert.equal(receipt.status, 200);
  return receipt.json;
};
async function goal(id, line, expected, check) {
  const row = { id, expected, contract: reference + line, actual: {}, status: 'blocked' };
  cases.push(row);
  try {
    row.status = await check(row.actual) ? 'passed' : 'failed';
  } catch (error) {
    row.error = String(error.message).split('\n')[0].slice(0, 230);
  }
}

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
function png(width, height) {
  return execFileSync('convert', ['-size', width + 'x' + height, 'xc:#164e63', '-strip', 'png:-']);
}
function draft(revision, subtitle, bytes) {
  return { revision, display_name: null, subtitle, palette: 'teal', logos: {
    light: bytes ? { operation: 'replace', mime_type: 'image/png', content_base64: bytes.toString('base64') } : { operation: 'keep' },
    dark: { operation: 'keep' },
  } };
}
async function logo(key, revision) {
  const route = path + '/logo';
  const traceId = randomUUID().replaceAll('-', '');
  const r = await fetch(base + route + '?theme=light&revision=' + revision, {
    headers: { authorization: 'Bearer ' + key, 'x-subkit-trace-id': traceId }, signal: AbortSignal.timeout(20000),
  });
  requests.push({ method: 'GET', path: route, status: r.status, traceId, execution: runId });
  const bytes = Buffer.from(await r.arrayBuffer());
  return { status: r.status, mime: r.headers.get('content-type'), hash: hash(bytes),
    png: bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' };
}
async function mcpClient(key) {
  let session, protocol;
  let id = 0;
  async function rpc(method, params, notification = false) {
    const requestId = notification ? undefined : ++id;
    const traceId = randomUUID().replaceAll('-', '');
    const r = await fetch(base + '/mcp', {
      method: 'POST', signal: AbortSignal.timeout(25000),
      headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json', 'x-subkit-trace-id': traceId,
        accept: 'application/json, text/event-stream', ...(session ? {'mcp-session-id': session} : {}),
        ...(protocol ? {'mcp-protocol-version': protocol} : {}) },
      body: JSON.stringify({ jsonrpc: '2.0', id: requestId, method, params }),
    });
    requests.push({ method: 'POST', path: '/mcp', status: r.status, traceId, execution: runId });
    session ||= r.headers.get('mcp-session-id');
    assert.equal(r.status, notification ? 202 : 200);
    if (notification) return;
    if (r.headers.get('content-type')?.includes('text/event-stream')) {
      const stream = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = '';
      try {
        for (;;) {
          const {value, done} = await stream.read();
          if (done) break;
          buffer += value;
          const frames = buffer.split(/\r?\n\r?\n/);
          buffer = frames.pop();
          for (const frame of frames) {
            const data = frame.split(/\r?\n/).find(line => line.startsWith('data:'));
            if (!data) continue;
            const envelope = JSON.parse(data.slice(5));
            if (envelope.id === requestId) return envelope;
          }
        }
      } finally { await stream.cancel(); }
      throw new Error('MCP response did not contain its request ID');
    }
    return r.json();
  }
  protocol = (await rpc('initialize', {
    protocolVersion: '2025-03-26', capabilities: {}, clientInfo: {name:'settings-qa',version:'1.0'},
  })).result.protocolVersion;
  await rpc('notifications/initialized', undefined, true);
  const list = await rpc('tools/list', {});
  return { tools: (list.result?.tools ?? []).map(tool => tool.name), async call(name, args) {
    const envelope = await rpc('tools/call', { name, arguments: args });
    const result = envelope.result;
    const data = result?.structuredContent ?? JSON.parse(result?.content?.find(part => part.type === 'text')?.text ?? '{}');
    return { data, error: Boolean(envelope.error || result?.isError),
      code: envelope.error?.code ?? data?.error_code ?? data?.code ?? null,
      message: envelope.error?.message ?? data?.message ?? null };
  } };
}
async function loginPage() {
  const p = await browser.newPage({ locale: 'en-US', viewport: { width: 1440, height: 960 } });
  await p.goto(base);
  await p.getByTestId('auth-provider-api-key').waitFor();
  return p;
}
try {
  const boot = (await request('/v1/bootstrap/complete', {
    key: null, method: 'POST', expected: 200,
    body: { token: bootstrapToken, admin_email: 'preview-admin@example.test',
      tenant_name: 'Synthetic Branding Team', llm_provider: 'mock', llm_api_key: 'mock' },
  })).json;
  admin = boot.api_key;
  const writer = await issueKey(boot.user_id, 'Synthetic branding editor');
  const observer = await createUser('branding-observer@example.test', 'Synthetic observer');
  assert.notEqual(observer.id, boot.user_id);
  const reader = await issueKey(observer.id, 'Independent branding readback');
  browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  await goal('branding-keeps-signed-out-login-at-product-default', ':10',
    'A fresh unbranded login retains the SubKit title and does not show the workspace subtitle after customization, while a fresh signed-in Cockpit displays the subtitle.', async actual => {
      const title = 'Synthetic branded entry';
      const previous = await loginPage();
      actual.baselineTitle = await previous.title();
      actual.baselineSubKit = /SubKit/i.test(await previous.locator('body').innerText());
      await previous.context().close();
      const saved = await branding('PUT', writer, draft((await read(reader)).revision, title));
      const persisted = await read(reader);
      actual.saved = { status: saved.status, subtitle: persisted.subtitle };
      const loggedOut = await loginPage();
      actual.loginTitle = await loggedOut.title();
      actual.loginSubKit = /SubKit/i.test(await loggedOut.locator('body').innerText());
      actual.draftOnLogin = (await loggedOut.locator('body').innerText()).includes(title);
      await screenshot(loggedOut, 'signed-out');
      const signedIn = await openCockpit(reader);
      actual.subtitleInCockpit = await signedIn.getByText(title, {exact: true}).first().isVisible();
      await screenshot(signedIn, 'signed-in');
      return actual.saved.status === 200 && actual.saved.subtitle === title && actual.baselineSubKit &&
        actual.loginSubKit && actual.loginTitle === actual.baselineTitle && !actual.draftOnLogin && actual.subtitleInCockpit;
    });

  await goal('branding-member-fetches-mcp-logo-without-inline-metadata-bytes', ':43',
    'MCP metadata reports the saved logo without inline bytes. The explicit MCP logo fetch returns the same normalized PNG as an independent HTTP read.', async actual => {
      const before = await read(reader);
      const saved = await branding('PUT', writer, draft(before.revision, 'MCP byte separation', png(93, 59)));
      const current = await read(reader);
      actual.saveStatus = saved.status;
      actual.http = await logo(writer, current.revision);
      const mcpKey = await issueKey(observer.id, 'Synthetic authoring MCP principal', ['mcp:authoring']);
      const client = await mcpClient(mcpKey);
      const meta = await client.call('get_tenant_branding', {});
      const asset = await client.call('get_tenant_branding_logo', {theme:'light',revision:current.revision});
      const encoded = asset.data.content_base64 ?? '';
      const bytes = Buffer.from(encoded, 'base64');
      actual.mcp = { metaError: meta.error, assetError: asset.error,
        metaCode: meta.code, assetCode: asset.code, metaMessage: meta.message, assetMessage: asset.message,
        toolListed: client.tools.includes('get_tenant_branding'), logoToolListed: client.tools.includes('get_tenant_branding_logo'), revision: meta.data.revision,
        logos: meta.data.logos, metadataContainsAsset: encoded !== '' && JSON.stringify(meta.data).includes(encoded),
        assetLength: bytes.length, hash: hash(bytes) };
      return actual.saveStatus === 200 && actual.http.status === 200 && actual.http.png &&
        !meta.error && !asset.error && actual.mcp.revision === current.revision && actual.mcp.logos?.light === true &&
        !actual.mcp.metadataContainsAsset && actual.mcp.assetLength > 0 && actual.mcp.hash === actual.http.hash;
    });

  await goal('branding-administrator-rejects-over-limit-pixel-count', ':24',
    'A 4,000,000-pixel PNG is accepted. A 4,002,000-pixel PNG is rejected with HTTP 400 branding_image_invalid and the previous logo and revision remain unchanged.', async actual => {
      const maximum = png(2000, 2000);
      const excess = png(2001, 2000);
      assert.ok(maximum.length < 2*1024*1024 && excess.length < 2*1024*1024);
      const initial = await read(reader);
      const accepted = await branding('PUT', writer, draft(initial.revision, 'Maximum allowed logo', maximum));
      const baseline = await read(reader);
      const first = await logo(reader, baseline.revision);
      const rejected = await branding('PUT', writer, draft(baseline.revision, 'Over-limit logo', excess));
      const final = await read(reader);
      const last = await logo(reader, final.revision);
      Object.assign(actual, { accepted: accepted.status, rejected: rejected.status, code: rejected.json?.code,
        acceptedBytes: maximum.length, rejectedBytes: excess.length, before: {revision:baseline.revision,...first},
        after: {revision:final.revision,subtitle:final.subtitle,...last} });
      return actual.accepted === 200 && baseline.revision === initial.revision + 1 && first.status === 200 && first.png &&
        actual.rejected === 400 && actual.code === 'branding_image_invalid' && final.revision === baseline.revision &&
        final.subtitle === 'Maximum allowed logo' && last.status === 200 && last.hash === first.hash;
    });
} catch (error) {
  process.exitCode = 1;
  console.error('Settings fixture stopped:', error.name, String(error.message).split('\n')[0].replace(/wf_live_[A-Za-z0-9_-]+/g, '[redacted]'));
} finally {
  if (browser) await browser.close();
  let logProof = false;
  try {
    const privateLog = runtime + '/engine.private.log';
    writeFileSync(privateLog, execFileSync('docker', ['logs', process.env.QA_ENGINE_CONTAINER], { maxBuffer: 16 * 1024 * 1024 }));
    const groups = new Map();
    for (const event of requests) {
      const key = JSON.stringify(event);
      groups.set(key, { ...event, count: (groups.get(key)?.count ?? 0) + 1 });
    }
    assert.ok(groups.size > 0);
    writeEngineRequestProof(evidence, startedAt, [...groups.values()], privateLog);
    logProof = true;
  } catch (error) {
    console.error('Engine request proof unavailable:', error.message);
    process.exitCode = 1;
  }
  writeFileSync(evidence + '/result.json', JSON.stringify({
    runId, startedAt: new Date(startedAt).toISOString(), finishedAt: new Date().toISOString(),
    logProof, cases: cases.map(row => logProof ? row : { ...row, status: 'blocked' }),
  }, null, 2) + '\n');
  if (cases.length !== 3 || cases.some(row => row.status !== 'passed')) process.exitCode = 1;
}
