import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright';
import { writeEngineRequestProof } from '../exploratory/engine-request-proof.mjs';

const { QA_BASE: base, QA_RUNTIME: runtime, QA_RELEASE_TAG: release } = process.env;
assert.equal(new URL(base).hostname, '127.0.0.1');
const reservation = JSON.parse(readFileSync(process.env.QA_INTAKE_RESERVATION));
const evidence = runtime + '/evidence';
const suffix = randomUUID().slice(0, 8);
const category = 'dispatch-' + suffix;
const items = '/v1/intake/items';
const proposals = '/v1/intake/proposals';
const sources = '/v1/knowledge-sources';
const startedAt = Date.now();
const report = { release, started: new Date(startedAt).toISOString(), cases: [] };
const humanBoundary = 'intake-curator-requires-cockpit-session-for-publishing';
const trace = [];
let admin, author, reader, browser, curator, curatorKey;

async function request(path, { key = admin, method = 'GET', body, expected } = {}) {
  const response = await fetch(base + path, {
    method,
    headers: { ...(key ? { authorization: 'Bearer ' + key } : {}),
      ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body && JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  });
  const data = await response.json().catch(() => null);
  trace.push({ method, path: path.split('?')[0], status: response.status, code: data?.code });
  if (expected) assert.equal(response.status, expected, method + ' ' + path + ' ' + (data?.code ?? ''));
  return { status: response.status, data };
}
async function userKey(name, role = 'member') {
  const { data } = await request('/v1/identity/users', { method: 'POST', expected: 201,
    body: { email: name.toLowerCase().replaceAll(' ', '-') + '@intake.example', display_name: name, role, invite: {} } });
  await request('/v1/identity/invites/redeem', { key: null, method: 'POST',
    expected: 200, body: { token: data.invite.plaintext_token } });
  return (await request('/v1/identity/api-keys', { method: 'POST', expected: 201, body: {
    owner_kind: 'user', owner_id: data.id, name,
    expires_at: new Date(Date.now() + 45 * 60000).toISOString(),
  } })).data.plaintext_key;
}
async function cockpit(key) {
  const page = await browser.newPage({ locale: 'en-US' });
  page.setDefaultTimeout(12000);
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  const [login] = await Promise.all([
    page.waitForResponse(response => response.request().method() === 'POST' &&
      new URL(response.url()).pathname === '/v1/identity/login/start'),
    field.locator('xpath=ancestor::form').locator('button[type=submit]').click(),
  ]);
  trace.push({ method: 'POST', path: '/v1/identity/login/start', status: login.status(), surface: 'Cockpit' });
  assert.equal(login.status(), 302);
  await field.waitFor({ state: 'hidden' });
  assert.equal(await page.evaluate(async () => (await fetch('/v1/cockpit/bootstrap')).status), 200);
  const skip = page.getByTestId('setup-skip');
  if (await skip.waitFor({ timeout: 4500 }).then(() => true, () => false)) await skip.click();
  return page;
}
async function screenshot(page, name) {
  await page.screenshot({ path: evidence + '/' + name + '.png', animations: 'disabled',
    mask: [page.locator('input[name=api_key]')] });
}
async function collect(title, body, options = {}) {
  return (await request(items, { key: author, method: 'POST', expected: 201,
    body: { title, body, category, captured_at: new Date().toISOString(),
      client_request_id: randomUUID(), ...options } })).data;
}
async function read(path) {
  return (await request(path, { key: reader, expected: 200 })).data;
}
async function propose(itemIds, title, body, target) {
  return (await request(proposals, { key: author, method: 'POST', expected: 201,
    body: { item_ids: itemIds, title, body, target } })).data;
}
function reviewUrl(item, proposal) {
  return base + '/cockpit/intake/' + item.id + '?tab=review&proposal=' + proposal.id;
}
async function confirm(item, proposal) {
  if (!curator) throw new Error('Cockpit sign-in prerequisite unavailable');
  await curator.goto(reviewUrl(item, proposal));
  const button = 'intake-proposal-' + proposal.id + '-confirm';
  await curator.getByTestId(button).click();
  const response = curator.waitForResponse(r => r.request().method() === 'POST' &&
    new URL(r.url()).pathname === proposals + '/' + proposal.id + '/confirm');
  await curator.getByTestId(button + '-dialog-confirm').click();
  const status = (await response).status();
  trace.push({ method: 'POST', path: proposals + '/' + proposal.id + '/confirm', status, surface: 'Cockpit' });
  assert.equal(status, 200);
  return read(proposals + '/' + proposal.id);
}
async function test(id, action) {
  if (!(id in reservation.goals)) return;
  const result = { id, expected: reservation.goals[id], observed: {} };
  report.cases.push(result);
  try {
    await action(result.observed);
    result.status = 'passed';
  } catch (error) {
    result.status = /prerequisite unavailable/.test(String(error.message)) ? 'blocked' :
      id === humanBoundary && error.code === 'ERR_ASSERTION' ? 'failed' : 'inconclusive';
    result.diagnostic = String(error.message).split('\n')[0];
  }
  if (curator && id !== 'intake-collector-redacts-credential-in-persisted-original') {
    await screenshot(curator, id).catch(() => {});
  }
}

function cli(args) {
  const home = runtime + '/briefing-' + randomUUID();
  mkdirSync(home, { mode: 0o700 });
  const output = execFileSync(runtime + '/subkit-linux-x64',
    args, {
      env: { PATH: process.env.PATH, HOME: home, SUBKIT_ENGINE_URL: base,
        SUBKIT_API_KEY: reader, NO_UPDATE_CHECK: '1', NO_COLOR: '1' },
      timeout: 25000, stdio: ['ignore', 'pipe', 'pipe'],
    });
  return JSON.parse(output);
}

try {
  const bootstrap = await request('/v1/bootstrap/complete', { key: null, method: 'POST', expected: 200,
    body: { token: readFileSync('bootstrap-token', 'utf8'), admin_email: 'curator@intake.example',
      tenant_name: 'Synthetic Intake QA', llm_provider: 'mock', llm_api_key: 'synthetic-offline' } });
  admin = bootstrap.data.api_key;
  author = await userKey('Contributor');
  reader = await userKey('Independent reader');
  curatorKey = await userKey('Reviewer', 'admin');
  browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM_EXECUTABLE,
    args: ['--no-proxy-server'] });
  try {
    curator = await cockpit(curatorKey);
  } catch (error) {
    report.cockpitPrerequisite = String(error.message).split('\n')[0];
  }

  await test(humanBoundary, async observed => {
    if (!curator) throw new Error('Cockpit sign-in prerequisite unavailable');
    const term = 'intakeapproval' + suffix;
    const body = term + ' identifies the afternoon handover log.';
    const item = await collect('Afternoon handover ' + term, body);
    const proposal = await propose([item.id], item.title, body, { name: item.title });
    const search = async () => (await read(sources + '/search?q=' + term)).hits
      .filter(hit => hit.source_name === item.title).map(hit => hit.knowledge_source_id);

    const initial = await read(proposals + '/' + proposal.id);
    observed.initial = { status: initial.status, target: initial.confirmed_target_id, hits: await search() };
    const denial = await request(proposals + '/' + proposal.id + '/confirm', {
      key: curatorKey, method: 'POST',
      body: { expected_revision: proposal.current_revision, digest: proposal.revision.digest },
    });
    const after = await read(proposals + '/' + proposal.id);
    observed.afterBearer = { status: denial.status, reason: denial.data?.code,
      proposal: after.status, target: after.confirmed_target_id, hits: await search() };
    await curator.goto(reviewUrl(item, proposal));
    await curator.getByRole('heading', { name: item.title, exact: true }).waitFor();
    await screenshot(curator, 'bearer-confirmation-after-engine-response');
    assert.deepEqual(observed.initial, { status: 'draft', target: null, hits: [] });
    assert.deepEqual(observed.afterBearer, { status: 403, reason: 'human_confirmation_required',
      proposal: 'draft', target: null, hits: [] });

    const confirmed = await confirm(item, proposal);
    const docs = await read(sources + '/' + confirmed.confirmed_target_id + '/content');
    observed.afterCockpit = { status: confirmed.status, target: confirmed.confirmed_target_id, hits: await search(),
      hasApprovedBody: docs.documents.some(doc => doc.content.includes(body)) };
    assert.equal(observed.afterCockpit.status, 'confirmed');
    assert.ok(observed.afterCockpit.target);
    assert.deepEqual([...new Set(observed.afterCockpit.hits)], [observed.afterCockpit.target]);
    assert.ok(observed.afterCockpit.hasApprovedBody);
    await curator.goto(base + '/cockpit/intake/' + item.id);
    await curator.getByTestId('kn-inbox-open-result').click();
    await curator.waitForURL(url => url.pathname === '/cockpit/knowledge/' + observed.afterCockpit.target);
    await screenshot(curator, 'cockpit-confirmation-published-source');
  });

  await test('intake-collector-rejects-request-id-reused-for-different-content', async observed => {
    const requestId = randomUUID();
    const title = 'Original dispatch record ' + suffix;
    const body = 'Use door four.';
    const category = 'collision-' + suffix;
    const item = await collect(title, body, { category, client_request_id: requestId });
    const retry = await request(items, { key: author, method: 'POST', body: {
      title, body: 'Use door nine.', category, client_request_id: requestId,
      captured_at: item.original_snapshot.captured_at,
    } });
    const reopened = await read(items + '/' + item.id);
    const list = await read(items + '?category=' + category);
    Object.assign(observed, { status: retry.status, code: retry.data?.code, original: reopened.original_snapshot.body,
      visibleItemIds: list.items.map(entry => entry.id), originalId: item.id, current: reopened.body });
    assert.equal(retry.status, 409);
    assert.deepEqual(observed.visibleItemIds, [item.id]);
    assert.equal(observed.original, body);
    assert.equal(observed.current, body);
  });

  await test('intake-curator-reviews-category-without-using-unrelated-items', async observed => {
    const selected = 'research-' + suffix;
    const other = 'planning-' + suffix;
    const a = await collect('North entrance schedule', 'Open at 8.', { category: selected });
    const b = await collect('South entrance schedule', 'Open at 9.', { category: selected });
    const excluded = await collect('Loading door schedule', 'Open at 10.', { category: other });
    const review = cli(['intake', 'review', '--category', selected, '--lang', 'de', '--json']);
    assert.equal(new URL(review.conversation_url).origin, base);
    const ids = review.items.map(item => item.id).sort();
    const conversationId = new URL(review.conversation_url).pathname.split('/').at(-1);
    const detail = await read('/v1/conversations/' + conversationId);
    const fresh = await cockpit(reader);
    try {
      await fresh.goto(review.conversation_url);
      const transcript = fresh.getByTestId('chat-transcript');
      await transcript.getByText(/neuen Einträge/i).first().waitFor();
      const body = await transcript.innerText();
      const persistedIds = detail.draft?.session?.intake_item_ids?.slice().sort();
      observed.persistedIds = persistedIds;
      observed.reviewLocked = detail.draft?.session?.intake_review_locked;
      Object.assign(observed, { conversationId, ids, category: review.category, excluded: excluded.id,
        selectedLabels: [a.title, b.title].filter(title => body.includes(title)),
        excludedLabel: body.includes(excluded.title), detailKeys: Object.keys(detail), categoryInChat: body.includes(selected) });
      await screenshot(fresh, 'category-review-reopened');
      assert.deepEqual(ids, [a.id, b.id].sort());
      assert.equal(observed.category, selected);
      assert.equal(observed.excludedLabel, false);
      assert.equal(observed.categoryInChat, true);
      assert.deepEqual(persistedIds, ids);
      assert.equal(observed.reviewLocked, true);
    } finally {
      await fresh.context().close();
    }
  });

  await test('intake-collector-redacts-credential-in-persisted-original', async observed => {
    const marker = 'ghp_' + randomUUID().replaceAll('-', '') + '0000';
    const title = 'Loading desk ' + suffix;
    const safe = 'Use the blue loading desk.';
    const item = await collect(title, safe + '\n' + marker, { source_url: 'https://example.test/loading' });
    const stored = await read(items + '/' + item.id);
    Object.assign(observed, { item: stored.id, redactions: stored.original_snapshot.redactions,
      currentContainsMarker: stored.body.includes(marker), originalContainsMarker: stored.original_snapshot.body.includes(marker),
      safeTextPreserved: [stored.body, stored.original_snapshot.body].every(text => text.includes(safe)),
      originalUrl: stored.original_snapshot.source_url });
    assert.ok(observed.redactions > 0);
    assert.ok(observed.safeTextPreserved);
    assert.equal(observed.currentContainsMarker || observed.originalContainsMarker, false);
    assert.equal(observed.originalUrl, 'https://example.test/loading');
  });

  await test('intake-curator-confirms-combined-source-with-all-originals', async observed => {
    const title = 'Dispatch handover ' + suffix;
    const left = await collect('Morning handover', 'The loading bay is blue.', { source_url: 'https://example.test/morning' });
    const right = await collect('Evening handover', 'Ring the bell after 18:00.', { source_url: 'https://example.test/evening' });
    const body = 'Use the blue loading bay. Ring the bell after 18:00.';
    const proposal = await propose([left.id, right.id], title, body, { name: title });
    const confirmed = await confirm(left, proposal);
    const content = await read(sources + '/' + confirmed.confirmed_target_id + '/content');
    const fresh = await cockpit(curatorKey);
    try {
      const reopened = [];
      for (const item of [left, right]) {
        await fresh.goto(base + '/cockpit/intake/' + item.id);
        await fresh.getByTestId('kn-inbox-open-result').click();
        await fresh.waitForURL(url => url.pathname === '/cockpit/knowledge/' + confirmed.confirmed_target_id);
        reopened.push(new URL(fresh.url()).pathname);
      }
      const originals = [];
      for (const item of [left, right]) originals.push((await read(items + '/' + item.id)).original_snapshot.source_url);
      Object.assign(observed, { decision: confirmed.status, source: confirmed.confirmed_target_id,
        documents: content.documents.map(doc => doc.content), reopened, originals, itemIds: [left.id, right.id] });
      await screenshot(fresh, 'combined-source-reopened');
      assert.equal(confirmed.status, 'confirmed');
      assert.ok(observed.documents.some(text => text.includes(body)));
      assert.deepEqual(originals, ['https://example.test/morning', 'https://example.test/evening']);
      assert.deepEqual(confirmed.revision.items.map(item => item.id).sort(), observed.itemIds.slice().sort());
      assert.ok(reopened.every(link => link.endsWith(confirmed.confirmed_target_id)));
    } finally {
      await fresh.context().close();
    }
  });

  await test('intake-curator-confirms-first-skill-for-agent-briefing', async observed => {
    const title = 'Count purple totes ' + suffix;
    const rule = 'Record purple tote count on card ' + suffix + '.';
    const item = await collect(title, rule);
    const proposal = await propose([item.id], title, rule, {
      skill: { new: { title, scope: 'global', category, tags: ['domain:' + category] } },
    });
    observed.beforeBriefingHasRule = cli(['agent', 'briefing', '--domains', category, '--json']).markdown.includes(rule);
    const confirmed = await confirm(item, proposal);
    const skill = await read('/v1/skills/' + confirmed.confirmed_target_id);
    Object.assign(observed, { decision: confirmed.status, target: skill.id, skillStatus: skill.status,
      afterBriefingHasRule: cli(['agent', 'briefing', '--domains', category, '--json']).markdown.includes(rule), original: (await read(items + '/' + item.id)).original_snapshot.body });
    assert.equal(observed.beforeBriefingHasRule, false);
    assert.equal(observed.afterBriefingHasRule, true);
    assert.equal(skill.status, 'active');
    assert.equal(observed.original, rule);
  });

  await test('intake-curator-distinguishes-same-title-captures-by-group', async observed => {
    const title = 'Gate hours ' + suffix;
    const options = [
      { category: 'northgate', label: 'Northgate', source_url: 'https://example.test/north' },
      { category: 'southgate', label: 'Southgate', source_url: 'https://example.test/south' },
    ];
    const captured = [];
    for (const option of options) {
      captured.push(await collect(title, 'Read the ' + option.label + ' roster.', {
        category: option.category, source_url: option.source_url,
      }));
    }
    if (!curator) throw new Error('Cockpit sign-in prerequisite unavailable');
    observed.items = [];
    for (const [index, option] of options.entries()) {
      await curator.goto(base + '/cockpit/intake?group=category&category=all');
      const row = curator.getByRole('row', { name: title, exact: true }).filter({
        hasText: option.label,
      });
      const group = await row.locator('xpath=preceding-sibling::tr[th][1]').innerText();
      await row.click();
      await curator.waitForURL(url => url.pathname === '/cockpit/intake/' + captured[index].id);
      await curator.getByRole('button', { name: 'More actions' }).click();
      const link = await curator.getByTestId('kn-inbox-openOriginal').getAttribute('href');
      const independent = await read(items + '/' + captured[index].id);
      observed.items.push({ group, id: independent.id, link, storedUrl: independent.original_snapshot.source_url,
        storedCategory: independent.category });
      assert.match(group, new RegExp(option.label, 'i'));
      assert.equal(link, option.source_url);
      assert.equal(independent.original_snapshot.source_url, option.source_url);
      assert.equal(independent.category, option.category);
    }
  });

  await test('knowledge-reader-finds-original-german-term-in-english-session', async observed => {
    const positiveTerm = 'Schlüsselübergabe';
    const neighborTerm = 'Türöffnung';
    const create = async (name, content) => (await request(sources + '/inline', {
      method: 'POST', expected: 201, body: { name: name + ' ' + suffix, content },
    })).data.id;
    const desired = await create(positiveTerm, 'Die Schlüsselübergabe erfolgt um 18 Uhr.');
    const control = await create(neighborTerm, 'Die Türöffnung erfolgt um 07 Uhr.');
    const search = async term => {
      const response = await fetch(base + sources + '/search?q=' + encodeURIComponent(term), {
        headers: { authorization: 'Bearer ' + reader, 'accept-language': 'en-US' },
        signal: AbortSignal.timeout(15000),
      });
      trace.push({ method: 'GET', path: sources + '/search', status: response.status, acceptLanguage: 'en-US' });
      assert.equal(response.status, 200);
      return [...new Set((await response.json()).hits.map(hit => hit.knowledge_source_id))];
    };
    for (let attempt = 1; attempt <= 20; attempt++) {
      const positiveHits = await search(positiveTerm);
      const controlHits = await search(neighborTerm);
      Object.assign(observed, { attempt, positiveTerm, neighborTerm, desired, control, positiveHits, controlHits });
      if (positiveHits.includes(desired) && controlHits.includes(control)) break;
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    const detail = await read(sources + '/' + desired + '/content');
    observed.originalExcerpt = detail.documents.find(doc => doc.content.includes(positiveTerm))?.content;
    assert.ok(observed.positiveHits.includes(desired));
    assert.ok(observed.controlHits.includes(control));
    assert.equal(observed.positiveHits[0], desired);
    assert.equal(observed.controlHits[0], control);
    assert.ok(observed.originalExcerpt.includes('18 Uhr'));
  });

  await test('intake-collectors-save-distinct-captures-in-new-shared-category', async observed => {
    observed.rounds = [];
    for (const attempt of [1, 2, 3]) {
      const category = 'new-desk-' + suffix + '-' + attempt;
      const payloads = ['Morning intake', 'Evening intake', 'Overnight intake'].map(title => ({
        title, body: title + ' note.', category, client_request_id: randomUUID(),
        captured_at: new Date().toISOString(),
      }));
      const preexisting = attempt === 3;
      if (preexisting) await collect('Category seed', 'Seed note.', { category });
      const submit = (body, index) => request(items, { method: 'POST', body, key: index % 2 ? reader : author });
      const replies = await Promise.all(payloads.map(submit));
      const list = await read(items + '?category=' + category);
      const receipt = { category, preexisting, requests: payloads.map(({ title, client_request_id }) => ({ title, client_request_id })),
        responses: replies.map(({ status, data }) => ({ status, code: data?.code, message: status === 409 ? data?.message : undefined })),
        firstRead: list.items.map(({ id, title }) => ({ id, title })), retries: [] };
      observed.rounds.push(receipt);
      if (attempt === 1 && curator) {
        await curator.goto(base + '/cockpit/intake?category=' + category);
        await curator.getByTestId('kn-inbox-summary').waitFor();
        await screenshot(curator, 'concurrent-intake-before-retry');
      }
      for (const [index, response] of replies.entries()) {
        if (response.status !== 201) {
          const retry = await submit(payloads[index], index);
          receipt.retries.push({ title: payloads[index].title, status: retry.status, id: retry.data?.id });
        }
      }
      receipt.finalRead = (await read(items + '?category=' + category)).items.map(({ id, title }) => ({ id, title }));
    }
    if (curator) {
      await curator.goto(base + '/cockpit/intake?category=' + observed.rounds[0].category);
      await curator.getByTestId('kn-inbox-summary').waitFor();
    }
    for (const round of observed.rounds) {
      assert.deepEqual(round.responses.map(r => r.status), [201, 201, 201]);
      const submitted = round.requests.map(r => r.title).sort();
      assert.deepEqual(round.firstRead.filter(item => submitted.includes(item.title)).map(item => item.title).sort(), submitted);
    }
  });

  await test('intake-curator-protects-restored-item-during-bulk-deletion', async observed => {
    if (!curator) throw new Error('Cockpit sign-in prerequisite unavailable');
    const group = 'discard-' + suffix;
    async function transition(item, state, key = author) {
      return (await request(items + '/' + item.id, { key, method: 'PATCH', expected: 200,
        body: { expected_version: item.version, state } })).data;
    }
    const fixtures = [];
    for (const title of ['Restore while open', 'Discarded for deletion', 'Unselected discard']) {
      fixtures.push(await transition(await collect(title, title + ' original', { category: group }), 'discarded'));
    }
    const [stale, deleteMe, unselected] = fixtures;
    await curator.goto(base + '/cockpit/intake?category=' + group);
    for (const item of [stale, deleteMe]) {
      await curator.getByRole('checkbox', { name: 'Select ' + item.title + ' for permanent deletion' }).click();
    }
    await curator.getByTestId('kn-inbox-bulk-delete').click();
    await curator.getByRole('alertdialog').waitFor();
    const restored = await transition(stale, 'collected');
    const receipts = Promise.all([stale, deleteMe].map(item => curator.waitForResponse(response =>
      response.request().method() === 'DELETE' && new URL(response.url()).pathname === items + '/' + item.id)));
    await curator.getByRole('alertdialog').getByRole('button', { name: 'Delete permanently' }).click();
    const statuses = (await receipts).map(response => response.status());
    const reopened = await read(items + '/' + stale.id);
    const discarded = await read(items + '/' + unselected.id);
    const deleted = await request(items + '/' + deleteMe.id, { key: reader });
    Object.assign(observed, { statuses, restoredVersion: restored.version, reopenedState: reopened.state,
      original: reopened.original_snapshot.body, deletedStatus: deleted.status, unselectedState: discarded.state });
    assert.deepEqual(statuses, [409, 204]);
    assert.equal(deleted.status, 404);
    assert.equal(reopened.state, 'collected');
    assert.equal(reopened.original_snapshot.body, stale.original_snapshot.body);
    assert.equal(discarded.state, 'discarded');
  });

  await test('intake-curator-appends-approved-material-without-overwriting-guide', async observed => {
    const title = 'Cold storage handover ' + suffix;
    const firstRule = 'Check the seal at 06:00.';
    const secondRule = 'Record the temperature after unloading.';
    const seed = await collect(title, firstRule, { source_url: 'https://example.test/seal' });
    const seedConfirmed = await confirm(seed, await propose([seed.id], title, firstRule, { name: title }));
    const targetId = seedConfirmed.confirmed_target_id;
    const before = await read(sources + '/' + targetId);
    const addition = await collect('Temperature supplement ' + suffix, secondRule,
      { source_url: 'https://example.test/temperature' });
    const pending = await propose([addition.id], addition.title, secondRule,
      { knowledge_source_id: targetId, expected_version: before.version });
    const baseline = await read(sources + '/' + targetId + '/content');
    const accepted = await confirm(addition, pending);
    const reopened = await read(sources + '/' + targetId + '/content');
    const saved = await read(sources + '/' + targetId);
    Object.assign(observed, { targetId, confirmedTargetId: accepted.confirmed_target_id,
      beforeVersion: before.version, afterVersion: saved.version,
      beforeDocuments: baseline.documents.map(doc => doc.content),
      afterDocuments: reopened.documents.map(doc => doc.content) });
    assert.equal(accepted.confirmed_target_id, targetId);
    assert.notEqual(saved.version, before.version);
    for (const original of baseline.documents) {
      assert.deepEqual(reopened.documents.find(doc => doc.path === original.path), original);
    }
    assert.ok(observed.beforeDocuments.some(doc => doc.includes(firstRule)));
    assert.ok(observed.afterDocuments.some(doc => doc.includes(secondRule) && /https:\/\/example\.test\/temperature(?![\w/-])/.test(doc)));
  });

  await test('knowledge-reader-uses-current-answer-after-source-withdrawal', async observed => {
    const topic = 'dockcheck' + suffix;
    const retiredFact = 'purple crating label';
    const controlFact = 'orange inspection label';
    const create = async (name, content) => (await request(sources + '/inline', {
      method: 'POST', expected: 201, body: { name, content },
    })).data;
    const retired = await create('Old ' + topic, topic + ' uses the ' + retiredFact + '.');
    const control = await create('Current ' + topic, topic + ' uses the ' + controlFact + '.');
    const question = 'Which label is used for ' + topic + '?';
    async function ask() {
      const created = await request('/v1/conversations', { key: reader, method: 'POST',
        expected: 201, body: { initial_message: question } });
      const id = created.data.conversation.id;
      const detail = await read('/v1/conversations/' + id);
      const serialized = JSON.stringify(detail);
      return { id, hasOldFact: serialized.includes(retiredFact),
        hasControlFact: serialized.includes(controlFact), mocked: serialized.includes('(mock)') };
    }
    observed.before = await ask();
    const deletion = await request(sources + '/' + retired.id, { method: 'DELETE', expected: 200 });
    observed.deleted = deletion.data.deleted;
    observed.after = await ask();
    observed.controlStillAccessible = (await read(sources + '/' + control.id + '/content')).documents
      .some(doc => doc.content.includes(controlFact));
    assert.notEqual(observed.before.id, observed.after.id);
    if (!observed.before.hasOldFact || !observed.after.hasControlFact) {
      throw new Error('Built-in mock echoed the question without a source-dependent baseline or retained-source answer.');
    }
    assert.equal(observed.deleted, true);
    assert.equal(observed.after.hasOldFact, false);
    assert.equal(observed.controlStillAccessible, true);
  });
} catch (error) {
  report.prerequisite = String(error.message).split('\n')[0];
} finally {
  if (browser) await browser.close();
  for (const [id, expected] of Object.entries(reservation.goals)) {
    if (!report.cases.some(result => result.id === id)) {
      report.cases.push({ id, expected, status: 'blocked', diagnostic: report.prerequisite });
    }
  }
  if (humanBoundary in reservation.goals) {
    try {
      const counts = new Map();
      for (const { method, path, status } of trace) {
        const id = JSON.stringify({ method, path, status, execution: null });
        counts.set(id, (counts.get(id) ?? 0) + 1);
      }
      writeEngineRequestProof(evidence, startedAt, [...counts].map(([fields, count]) => ({
        ...JSON.parse(fields), count,
      })));
    } catch (error) {
      report.evidenceError = String(error.message).split('\n')[0];
      report.cases.find(result => result.id === humanBoundary).status = 'inconclusive';
    }
    if (report.cases.some(result => result.status !== 'passed')) process.exitCode = 1;
  }
  report.finished = new Date().toISOString();
  writeFileSync(evidence + '/result.json', JSON.stringify(report, null, 2) + '\n');
  writeFileSync(evidence + '/runtime.jsonl', trace.map(event => JSON.stringify(event)).join('\n') + '\n');
}
