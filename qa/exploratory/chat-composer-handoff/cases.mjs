import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { appendFileSync, writeFileSync } from 'node:fs';
import { setTimeout as pause } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { writeEngineRequestProof } from '../engine-request-proof.mjs';
import { subjectEngineVersion } from '../subject-version.mjs';

const env = process.env;
const release = JSON.parse(env.QA_RELEASE ?? '{}');
const tray = '/v1/chat/composer/attachments';
const conversations = '/v1/conversations';
const out = env.QA_RESULTS;
const privacyGoal = 'chat-composer-keeps-private-handoff-with-its-owner';
const sizeGoal = 'chat-composer-rejects-oversized-attachment-without-creating-file';
const existingSizeGoal = 'chat-member-keeps-oversized-existing-file-out-of-conversation';
const selectedGoal = env.QA_CHAT_ATTACHMENT_PRIVACY === '1' ? privacyGoal :
  env.QA_CHAT_ATTACHMENT_SIZE === '1' ? sizeGoal :
  env.QA_CHAT_ATTACHMENT_EXISTING_SIZE === '1' ? existingSizeGoal : null;
const dedicatedGoals = [privacyGoal, sizeGoal, existingSizeGoal];
const report = {
  release: env.QA_RELEASE_TAG ?? release.tag ?? null,
  product_commit: release.product_commit ?? null,
  contract: release.product_commit
    ? 'https://github.com/MikeBild/subkit/blob/' + release.product_commit + '/apps/engine/src/http/reference/reference-files-results-signals.en.md#files-for-your-next-chat-message'
    : null,
  persona: 'One disposable workspace member receiving files into the Cockpit chat composer',
  engine_binary_sha256: env.QA_ENGINE_BINARY_SHA, image: env.SUBKIT_IMAGE,
  image_config: env.QA_ENGINE_ID, cli_binary_sha256: env.QA_CLI_SHA, machine_sha256: env.QA_MACHINE_SHA,
  cases: [],
};
const save = () => writeFileSync(out + '/observations.json', JSON.stringify(report, null, 2) + '\n');
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
let memberKey;
let freshKey;
let page;
let browser;
let current;

function receipt(surface, method, path, status, code) {
  if (!path.startsWith(tray) && !path.startsWith(conversations) && !path.startsWith('/v1/files/')) return;
  appendFileSync(out + '/http-receipts.jsonl', JSON.stringify({
    goal: current?.id, surface, method, path, status, ...(code ? { code } : {}),
  }) + '\n');
}

async function call(path, { key = memberKey, method = 'GET', body, status = 200, bytes = false } = {}) {
  const response = await fetch(env.QA_BASE + path, {
    method, signal: AbortSignal.timeout(20000),
    headers: { ...(key ? { Authorization: 'Bearer ' + key } : {}),
      ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const result = bytes && response.ok ? Buffer.from(await response.arrayBuffer())
    : await response.json().catch(() => null);
  receipt('public-api', method, path, response.status, result?.code);
  assert.equal(response.status, status, method + ' ' + path + ' ' + (result?.code ?? ''));
  return result;
}

function asFile(file) {
  return { id: file.id, filename: file.filename, slug: file.slug,
    content_type: file.content_type, size_bytes: file.size_bytes, reference: file.reference };
}

const stage = (name) => call(tray, {
  method: 'POST', status: 201,
  body: { filename: name + '.txt', content_type: 'text/plain',
    content_base64: Buffer.from('Synthetic handoff contents for ' + name + '\n').toString('base64') },
});
const restage = item => call(tray, {
  method: 'POST', status: 201, body: { $file: item.file.id },
});
const list = async (key) => (await call(tray, { key })).items;
const remove = id => call(tray + '/' + id, { method: 'DELETE', status: 204 });
const create = async () => (await call(conversations, { method: 'POST', body: {}, status: 201 })).conversation.id;
const linked = async (id, key) => (await call(conversations + '/' + id + '/attachments', { key })).attachments.map(asFile);
const claim = (id, ids, status = 200) => call(tray + '/claim', {
  method: 'POST', status, body: { conversation_id: id, ids },
});
const ids = items => items.map(item => item.id);
const names = items => items.map(item => item.file.filename);
const chipNames = p => p.locator('[data-testid^="chat-tray-"][data-testid$="-open"]').allTextContents();
const shownFilenames = labels => labels.map(label => label.split(' · ')[0]);
const chip = (p, index) => p.getByTestId('chat-tray-' + index + '-open');
const screenshot = (name, p = page) => p.screenshot({ path: out + '/' + name + '.png', animations: 'disabled' });

async function verifiedContent(item, key = freshKey) {
  const content = await call('/v1/files/' + item.file.id + '/content', { key, bytes: true });
  const expected = 'Synthetic handoff contents for ' + item.file.filename.replace(/\.txt$/, '') + '\n';
  assert.equal(content.toString(), expected);
  return { ...asFile(item.file), contents: content.toString(), sha256: sha256(content) };
}

async function cockpit(key) {
  const context = await browser.newContext({ locale: 'en-US', colorScheme: 'light', viewport: { width: 1440, height: 900 } });
  const p = await context.newPage();
  p.setDefaultTimeout(9000);
  p.on('response', response => {
    const url = new URL(response.url());
    if (url.origin === env.QA_BASE) receipt('cockpit', response.request().method(), url.pathname, response.status());
  });
  await p.goto(env.QA_BASE);
  await p.getByTestId('auth-provider-api-key').click();
  const field = p.locator('input[name=api_key]');
  await field.fill(key);
  await Promise.all([
    p.waitForURL(/\/cockpit(?:[/?#]|$)/),
    field.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  const skip = p.getByTestId('setup-skip');
  if (await skip.waitFor({ timeout: 2000 }).then(() => true, () => false)) await skip.click();
  return p;
}

async function run(id, expected, work) {
  if (selectedGoal ? id !== selectedGoal : dedicatedGoals.includes(id)) return;
  current = { id, expected, observations: {} };
  report.cases.push(current);
  try {
    for (const item of await list()) await remove(item.id);
    await work(current.observations);
    current.status ??= 'passed';
    if (current.status === 'failed') process.exitCode = 1;
  } catch (error) {
    current.status = 'needs_triage';
    current.error = String(error.message).replace(/wf_live_[\w-]+/g, '[redacted]').slice(0, 900);
    process.exitCode = 1;
    if (page) await screenshot(id + '-failed').catch(() => {});
  }
  save();
}

try {
  assert.equal((await call('/health')).version, subjectEngineVersion(env));
  const bootstrap = await call('/v1/bootstrap/complete', { method: 'POST', body: {
    token: env.SUBKIT_BOOTSTRAP_KEY, admin_email: 'handoff-admin@subkit-qa.example',
    tenant_name: 'Synthetic Composer QA', llm_provider: 'mock', llm_api_key: 'mock',
  } });
  const user = await call('/v1/identity/users', { key: bootstrap.api_key, method: 'POST', status: 201,
    body: { email: 'handoff-member@subkit-qa.example', display_name: 'Handoff member', role: 'member', invite: {} } });
  await call('/v1/identity/invites/redeem', { method: 'POST', body: { token: user.invite.plaintext_token } });
  async function credential(name, owner = user.id) {
    return (await call('/v1/identity/api-keys', { key: bootstrap.api_key, method: 'POST', status: 201, body: {
      owner_kind: 'user', owner_id: owner, name, expires_at: new Date(Date.now() + 45 * 60000).toISOString(),
    } })).plaintext_key;
  }
  memberKey = await credential('Synthetic member handoff');
  freshKey = await credential('Independent same-member readback');
  report.member_id = user.id;
  const module = env.QA_PLAYWRIGHT_MODULE ? pathToFileURL(env.QA_PLAYWRIGHT_MODULE).href : 'playwright';
  const { chromium } = await import(module);
  browser = await chromium.launch({ executablePath: env.QA_CHROMIUM_EXECUTABLE });
  report.chromium = browser.version();
  page = await cockpit(memberKey);

  await run(privacyGoal, 'Another member cannot view, remove or claim a pending attachment. The owner can still claim the same file and read its exact contents.', async o => {
    report.persona = 'Two disposable workspace members with separate Cockpit sessions';
    const peer = await call('/v1/identity/users', {
      key: bootstrap.api_key, method: 'POST', status: 201,
      body: { email: 'handoff-peer@subkit-qa.example', display_name: 'Handoff peer', role: 'member', invite: {} },
    });
    await call('/v1/identity/invites/redeem', { method: 'POST', body: { token: peer.invite.plaintext_token } });
    assert.notEqual(peer.id, user.id);
    const peerKey = await credential('Other member', peer.id);
    const privateAttachment = await stage('dispatch-private');
    const peerConversation = (await call(conversations, { key: peerKey, method: 'POST', body: {}, status: 201 })).conversation.id;
    const peerPage = await cockpit(peerKey);
    let ownerPage;
    try {
      const [peerTray] = await Promise.all([
        peerPage.waitForResponse(response => new URL(response.url()).pathname === tray && response.request().method() === 'GET'),
        peerPage.goto(env.QA_BASE + '/cockpit/chat'),
      ]);
      await peerPage.getByTestId('chat-composer-input').waitFor();
      o.peerBrowserPending = (await peerTray.json()).items.map(item => item.id);
      assert.deepEqual(o.peerBrowserPending, []);
      o.peerBrowserChips = await chipNames(peerPage);
      assert.deepEqual(o.peerBrowserChips, []);
      await screenshot('other-member-empty-composer', peerPage);
      await call(tray + '/' + privateAttachment.id, { key: peerKey, method: 'DELETE', status: 404 });
      await call(tray + '/claim', {
        key: peerKey, method: 'POST', status: 404,
        body: { conversation_id: peerConversation, ids: [privateAttachment.id] },
      });
      o.peerConversationAttachments = await linked(peerConversation, peerKey);
      assert.deepEqual(o.peerConversationAttachments, []);
      ownerPage = await cockpit(freshKey);
      await ownerPage.goto(env.QA_BASE + '/cockpit/chat');
      await chip(ownerPage, 0).getByText(privateAttachment.file.filename, { exact: false }).waitFor();
      o.ownerPendingAfterRefusals = ids(await list(freshKey));
      assert.deepEqual(o.ownerPendingAfterRefusals, [privateAttachment.id]);
      await screenshot('owner-composer-keeps-private-file', ownerPage);
      const ownerConversation = await create();
      await claim(ownerConversation, [privateAttachment.id]);
      o.ownerPendingAfterClaim = ids(await list(freshKey));
      assert.deepEqual(o.ownerPendingAfterClaim, []);
      o.ownerAttachments = await linked(ownerConversation, freshKey);
      assert.deepEqual(o.ownerAttachments.map(file => file.id), [privateAttachment.file.id]);
      o.claimedBytes = await verifiedContent(privateAttachment);
    } finally {
      await ownerPage?.context().close();
      await peerPage.context().close();
    }
  });

  await run(sizeGoal, 'A 5 MiB attachment is accepted and byte-identical. One byte above the limit is refused without creating a file or changing the pending tray.', async o => {
    const maxBytes = 5 * 1024 * 1024;
    const acceptedName = 'dispatch-5-mib.txt';
    const refusedName = 'dispatch-too-large.txt';
    const acceptedBytes = Buffer.alloc(maxBytes, 'x');
    const refusedBytes = Buffer.alloc(maxBytes + 1, 'y');
    const payload = (filename, bytes) => ({
      filename, content_type: 'text/plain', content_base64: bytes.toString('base64'),
    });
    const fileIds = async () => (await call('/v1/files', { key: freshKey })).items.map(file => file.id).sort();
    const existing = await stage('keep-existing-handoff');
    o.before = { pending: ids(await list(freshKey)), files: await fileIds() };
    const refusal = await call(tray, { method: 'POST', status: 413, body: payload(refusedName, refusedBytes) });
    o.refusal = { bytes: refusedBytes.length, status: 413, code: refusal?.code };
    assert.equal(refusal?.code, 'too_large');
    o.afterRefusal = { pending: ids(await list(freshKey)), files: await fileIds() };
    assert.deepEqual(o.afterRefusal, o.before);
    const accepted = await call(tray, { method: 'POST', status: 201, body: payload(acceptedName, acceptedBytes) });
    assert.equal(accepted.file.size_bytes, maxBytes);
    const content = await call('/v1/files/' + accepted.file.id + '/content', { key: freshKey, bytes: true });
    o.accepted = { bytes: content.length, sha256: sha256(content), expectedSha256: sha256(acceptedBytes) };
    assert.deepEqual(content, acceptedBytes);
    const reopened = await cockpit(freshKey);
    try {
      await reopened.goto(env.QA_BASE + '/cockpit/chat');
      await chip(reopened, 1).waitFor();
      o.reopened = shownFilenames(await chipNames(reopened));
      assert.deepEqual(o.reopened, [acceptedName, existing.file.filename]);
      await screenshot('reopened-after-attachment-size-refusal', reopened);
    } finally {
      await reopened.context().close();
    }
  });

  await run(existingSizeGoal, 'A previously stored file above the 5 MiB limit cannot enter a chat. The existing Files object remains unchanged.', async o => {
    const startedAt = Date.now();
    const filename = 'warehouse-synthetic-oversized.txt';
    const bytes = Buffer.alloc(5 * 1024 * 1024 + 1, 'z');
    const inputPath = env.QA_RUNTIME + '/' + filename;
    writeFileSync(inputPath, bytes);
    const uploaded = JSON.parse(execFileSync(env.QA_COMPOSER_CLI, ['files', 'upload', inputPath, '--json'], {
      encoding: 'utf8', timeout: 30000,
      env: { PATH: env.PATH, HOME: env.QA_RUNTIME + '/home', SUBKIT_ENGINE_URL: env.QA_BASE, SUBKIT_API_KEY: memberKey },
    }));
    assert.equal(uploaded.size_bytes, bytes.length);
    const path = '/v1/files/' + uploaded.id + '/content';
    assert.deepEqual(await call(path, { key: freshKey, bytes: true }), bytes);
    const inline = await call(tray, {
      method: 'POST', status: 413,
      body: { filename, content_type: 'text/plain', content_base64: bytes.toString('base64') },
    });
    assert.equal(inline.code, 'too_large');
    assert.deepEqual(await list(freshKey), []);
    o.inlineControl = { status: 413, code: inline.code, bytes: bytes.length, sha256: sha256(bytes) };
    const small = await stage('ordinary-size-control');
    const conversation = await create();
    const response = await fetch(env.QA_BASE + tray, {
      method: 'POST', headers: { Authorization: 'Bearer ' + memberKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({ $file: uploaded.id }), signal: AbortSignal.timeout(20000),
    });
    const body = await response.json();
    receipt('public-api', 'POST', tray, response.status, body.code);
    o.storage = { id: uploaded.id, bytes: bytes.length, sha256: sha256(bytes) };
    o.stage = { status: response.status, code: body.code, pendingId: body.id };
    const parked = await list(freshKey);
    o.freshTray = parked.map(item => ({ id: item.id, file: asFile(item.file) }));
    const ui = await cockpit(freshKey);
    try {
      await ui.goto(env.QA_BASE + '/cockpit/chat');
      await ui.getByTestId('chat-composer-input').waitFor();
      const offered = ui.getByText(filename, { exact: false }).first();
      if (response.status === 201) {
        assert.equal(body.file.id, uploaded.id);
        assert.ok(parked.some(item => item.file.id === uploaded.id));
        await offered.waitFor();
        await screenshot('oversized-stored-file-offered-in-chat', ui);
        await claim(conversation, [body.id, small.id]);
      } else {
        assert.equal(response.status, 413);
        assert.equal(body.code, 'too_large');
        assert.deepEqual(ids(parked), [small.id]);
        assert.equal(await offered.count(), 0);
        await screenshot('oversized-stored-file-refused-in-chat', ui);
        await claim(conversation, [small.id]);
      }
    } finally { await ui.context().close(); }
    const attached = await linked(conversation, freshKey);
    o.claimed = attached;
    assert.ok(attached.some(file => file.id === small.file.id));
    assert.deepEqual(await call(path, { key: freshKey, bytes: true }), bytes);
    const rawLog = env.QA_RUNTIME + '/engine.private.log';
    writeFileSync(rawLog, execFileSync('docker', ['logs', env.QA_COMPOSER_ENGINE_CONTAINER],
      { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 }));
    writeEngineRequestProof(out, startedAt, [
      { method: 'POST', path: tray, status: 413 },
      ...(response.status === 413 ? [] : [{ method: 'POST', path: tray, status: response.status }]),
      { method: 'GET', path: tray, status: 200 },
      { method: 'POST', path: tray + '/claim', status: 200 },
      { method: 'GET', path: conversations + '/' + conversation + '/attachments', status: 200 },
      { method: 'GET', path, status: 200, count: 2 },
    ], rawLog);
    const leaked = attached.some(file => file.id === uploaded.id);
    assert.equal(leaked, response.status === 201);
    if (leaked) current.status = 'failed';
  });

  await run('focus-offers-new-file', 'An already open composer offers a newly staged file when Cockpit regains focus.', async o => {
    await page.goto(env.QA_BASE + '/cockpit/chat');
    await page.getByTestId('chat-composer-input').waitFor();
    const other = await page.context().newPage();
    try {
      // Playwright otherwise forces document.hasFocus() true in each page.
      for (const tab of [page, other]) {
        const session = await tab.context().newCDPSession(tab);
        await session.send('Emulation.setFocusEmulationEnabled', { enabled: false });
        await session.detach();
      }
      await other.bringToFront();
      o.focus_before = await page.evaluate(() => document.hasFocus());
      o.ui_before = await chipNames(page);
      assert.equal(o.focus_before, false);
      assert.deepEqual(o.ui_before, []);
      o.staged = await stage('focus');
      const [refreshed] = await Promise.all([
        page.waitForResponse(r => new URL(r.url()).pathname === tray && r.request().method() === 'GET'),
        page.bringToFront(),
      ]);
      o.refresh_status = refreshed.status();
      o.focus_after = await page.evaluate(() => document.hasFocus());
      await chip(page, 0).waitFor();
      o.ui_after = await chipNames(page);
      o.pending = await list(freshKey);
      o.content = await verifiedContent(o.staged);
      assert.equal(o.focus_after, true);
      assert.equal(o.refresh_status, 200);
      assert.deepEqual(shownFilenames(o.ui_after), [o.staged.file.filename]);
      assert.deepEqual(ids(o.pending), [o.staged.id]);
      await screenshot('focus-offers-new-file');
    } finally { await other.close(); }
  });

  await run('remove-one-pending-file', 'Cockpit removes the chosen entry while the other pending entry and both original files survive.', async o => {
    const keep = await stage('keep');
    const discard = await stage('discard');
    await page.goto(env.QA_BASE + '/cockpit/chat');
    await chip(page, 1).waitFor();
    o.ui_before = await chipNames(page);
    o.before = await list(freshKey);
    assert.deepEqual(names(o.before), ['discard.txt', 'keep.txt']);
    assert.deepEqual(shownFilenames(o.ui_before), names(o.before));
    await screenshot('remove-before');
    const index = o.ui_before.findIndex(value => value.includes(discard.file.filename));
    assert.ok(index >= 0);
    const [deleted] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname === tray + '/' + discard.id && r.request().method() === 'DELETE'),
      page.getByTestId('chat-tray-' + index + '-remove').click(),
    ]);
    o.ui_delete_status = deleted.status();
    o.after = await list(freshKey);
    await chip(page, 1).waitFor({ state: 'hidden' });
    o.ui_after = await chipNames(page);
    o.contents = await Promise.all([discard, keep].map(item => verifiedContent(item)));
    assert.equal(o.ui_delete_status, 204);
    assert.deepEqual(ids(o.after), [keep.id]);
    assert.deepEqual(shownFilenames(o.ui_after), [keep.file.filename]);
    await screenshot('remove-after');
  });

  await run('selective-conversation-handoff', 'Claim exactly two selected files. A fresh sign-in sees the remaining file and the target conversation has exactly the selected files.', async o => {
    const first = await stage('select-first');
    const remaining = await stage('leave-pending');
    const last = await stage('select-last');
    o.before = await list();
    assert.deepEqual(ids(o.before), [last.id, remaining.id, first.id]);
    const id = await create();
    o.conversation_id = id;
    o.attachments_before = await linked(id, freshKey);
    assert.deepEqual(o.attachments_before, []);
    o.claim_ids = [first.id, last.id];
    o.claim_returned = (await claim(id, o.claim_ids)).attachments.map(asFile);
    const fresh = await cockpit(freshKey);
    try {
      const attachmentPath = conversations + '/' + id + '/attachments';
      const [readback] = await Promise.all([
        fresh.waitForResponse(r => new URL(r.url()).pathname === attachmentPath && r.request().method() === 'GET'),
        fresh.goto(env.QA_BASE + '/cockpit/chat/' + id),
      ]);
      await chip(fresh, 0).waitFor();
      o.fresh_route = new URL(fresh.url()).pathname;
      o.fresh_ui = await chipNames(fresh);
      o.pending_after = await list(freshKey);
      o.attachments_after = await linked(id, freshKey);
      o.fresh_session_attachment_status = readback.status();
      receipt('fresh-cockpit-session', 'GET', conversations + '/' + id + '/attachments', readback.status());
      assert.equal(readback.status(), 200);
      o.fresh_session_attachments = (await readback.json()).attachments.map(asFile);
      o.contents = await Promise.all([first, last, remaining].map(item => verifiedContent(item)));
      const selected = [first.file.id, last.file.id].sort();
      assert.deepEqual(o.claim_returned.map(file => file.id).sort(), selected);
      assert.deepEqual(o.attachments_after.map(file => file.id).sort(), selected);
      assert.deepEqual(ids(o.pending_after), [remaining.id]);
      assert.deepEqual(o.fresh_session_attachments, o.attachments_after);
      assert.deepEqual(shownFilenames(o.fresh_ui), [remaining.file.filename]);
      await screenshot('selective-fresh-session', fresh);
    } finally { await fresh.context().close(); }
  });

  await run('restage-selected-file', 'A previously claimed file can be staged again. Repeating the stage renews the waiting time and preserves one entry and the same file and conversation link.', async o => {
    const selected = await stage('reusable');
    const id = await create();
    await claim(id, [selected.id]);
    o.pending_after_claim = await list();
    assert.deepEqual(o.pending_after_claim, []);
    o.first_restage = await restage(selected);
    await pause(50);
    o.second_restage = await restage(selected);
    o.pending_after = await list(freshKey);
    o.linked_after = await linked(id, freshKey);
    o.content = await verifiedContent(selected);
    assert.equal(o.first_restage.file.id, selected.file.id);
    assert.equal(o.second_restage.file.id, selected.file.id);
    assert.equal(o.first_restage.id, o.second_restage.id);
    assert.ok(Date.parse(o.second_restage.expires_at) > Date.parse(o.first_restage.expires_at));
    assert.deepEqual(ids(o.pending_after), [o.second_restage.id]);
    assert.deepEqual(o.linked_after.map(file => file.id), [selected.file.id]);
  });

  await run('own-stale-selection-is-atomic', 'A claim mixing the member’s removed entry and a still-waiting entry returns 404 and leaves both tray and links unchanged. A corrected selection can then succeed.', async o => {
    const stale = await stage('stale');
    const live = await stage('still-waiting');
    const id = await create();
    await remove(stale.id);
    o.request_ids = [live.id, stale.id];
    o.tray_before = await list();
    o.links_before = await linked(id, freshKey);
    const rejection = await claim(id, o.request_ids, 404);
    o.rejection = { status: 404, code: rejection.code, message: rejection.message,
      missing: rejection.details?.missing ?? rejection.missing };
    o.tray_after = await list(freshKey);
    o.links_after = await linked(id, freshKey);
    assert.equal(o.rejection.code, 'not_found');
    assert.deepEqual(o.tray_after, o.tray_before);
    assert.deepEqual(o.links_after, o.links_before);
    assert.deepEqual(ids(o.tray_after), [live.id]);
    assert.deepEqual(o.links_after, []);
    o.corrected = (await claim(id, [live.id])).attachments.map(asFile);
    o.corrected_links = await linked(id, freshKey);
    o.corrected_pending = await list(freshKey);
    assert.deepEqual(o.corrected_links.map(file => file.id), [live.file.id]);
    assert.deepEqual(o.corrected_pending, []);
  });

  await run('recover-at-ten-file-capacity', 'The eleventh entry returns 409 composer_full with the existing ordered list intact. Remove one entry in Cockpit and retry to restore ten.', async o => {
    o.staged = [];
    for (let i = 1; i <= 10; i++) o.staged.push(await stage('capacity-' + String(i).padStart(2, '0')));
    o.before = await list();
    assert.deepEqual(ids(o.before), ids(o.staged).reverse());
    const upload = { filename: 'capacity-11.txt', content_type: 'text/plain',
      content_base64: Buffer.from('Synthetic handoff contents for capacity-11\n').toString('base64') };
    const rejection = await call(tray, { method: 'POST', status: 409, body: upload });
    o.rejection = { status: 409, code: rejection.code, message: rejection.message };
    o.after_refusal = await list(freshKey);
    assert.equal(o.rejection.code, 'composer_full');
    assert.deepEqual(o.after_refusal, o.before);
    await page.goto(env.QA_BASE + '/cockpit/chat');
    await chip(page, 9).waitFor();
    o.ui_before = await chipNames(page);
    assert.deepEqual(shownFilenames(o.ui_before), names(o.before));
    await screenshot('capacity-before');
    const dropped = o.staged.at(-1);
    const index = o.ui_before.findIndex(value => value.includes(dropped.file.filename));
    assert.ok(index >= 0);
    const [deleted] = await Promise.all([
      page.waitForResponse(r => new URL(r.url()).pathname === tray + '/' + dropped.id && r.request().method() === 'DELETE'),
      page.getByTestId('chat-tray-' + index + '-remove').click(),
    ]);
    o.ui_delete_status = deleted.status();
    o.after_remove = await list(freshKey);
    o.retried = await call(tray, { method: 'POST', status: 201, body: upload });
    o.after_retry = await list(freshKey);
    o.retry_contents = await verifiedContent(o.retried);
    assert.equal(o.ui_delete_status, 204);
    assert.equal(o.after_remove.length, 9);
    assert.deepEqual(ids(o.after_retry), [o.retried.id, ...ids(o.before.slice(1))]);
    await page.reload();
    await chip(page, 9).waitFor();
    o.ui_after = await chipNames(page);
    assert.deepEqual(shownFilenames(o.ui_after), names(o.after_retry));
    await screenshot('capacity-recovered');
  });
} catch (error) {
  report.setup_error = String(error.message).replace(/wf_live_[\w-]+/g, '[redacted]').slice(0, 900);
  process.exitCode = 1;
} finally {
  await browser?.close();
  save();
}
