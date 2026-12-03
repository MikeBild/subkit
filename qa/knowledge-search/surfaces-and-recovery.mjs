import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { setTimeout as delay } from 'node:timers/promises';
import { chromium } from 'playwright';

export async function knowledgeSurfacesAndRecovery(env) {
  const { run, request, sources, admin, member, editor, base, runtime, evidence, record, observe } = env;
  async function ok(method, path, options, status = 200) {
    const reply = await request(method, path, options);
    assert.equal(reply.status, status, method + ' ' + path + ': ' + (reply.data?.code ?? ''));
    return reply.data;
  }
  const owner = path => ok('GET', path, { key: admin });
  const read = path => ok('GET', path, { key: member });
  const inline = body => ok('POST', sources + '/inline', { body }, 201);
  const routeOf = url => new URL(url).pathname;

  async function browserCase(key, action) {
    const browser = await chromium.launch({ executablePath: process.env.QA_CHROMIUM_EXECUTABLE,
      args: ['--no-sandbox', '--no-proxy-server'] });
    try {
      const page = await browser.newPage({ locale: 'en-US', timezoneId: 'Europe/Berlin',
        viewport: { width: 1280, height: 960 } });
      page.setDefaultTimeout(12000);
      page.on('response', response => {
        const route = routeOf(response.url());
        if (!route.startsWith('/v1/knowledge-sources') && route !== '/v1/identity/login/start') return;
        const method = response.request().method();
        record(method, route, response.status());
        observe({ surface: 'Cockpit', method, path: route, status: response.status(), at: new Date().toISOString() });
      });
      await page.goto(base);
      await page.getByTestId('auth-provider-api-key').click();
      const field = page.locator('input[name=api_key]').filter({ visible: true }).first();
      await field.fill(key);
      await field.locator('xpath=ancestor::form').locator('button[type=submit]').click();
      await page.waitForURL(/\/cockpit(?:[/?#]|$)/);
      const skip = page.getByTestId('setup-skip');
      if (await skip.waitFor({ timeout: 2500 }).then(() => true, () => false)) await skip.click();
      await action(page);
    } finally {
      await browser.close();
    }
  }

  await run('knowledge-curator-cancels-unsaved-cockpit-markdown-edit', async () => {
    const original = 'Original synthetic loading instruction.';
    const rejected = 'Unsaved synthetic loading instruction.';
    const replacement = 'Approved synthetic loading instruction.';
    const source = await inline({ name: 'Synthetic dock guide', content: original });
    const route = sources + '/' + source.id;
    const textRoute = route + '/content';
    const before = await read(textRoute);
    const historyBefore = await read(route + '/history');
    await browserCase(editor, async page => {
      await page.goto(base + '/cockpit/knowledge/' + source.id);
      async function edit() {
        await page.getByTestId('kn-menu').click();
        await page.getByTestId('kn-sources-editText').click();
        const field = page.locator('textarea#src-body');
        await field.waitFor();
        return field;
      }
      const field = await edit();
      assert.equal(await field.inputValue(), original);
      await field.fill(rejected);
      assert.equal(await field.inputValue(), rejected);
      const start = Date.now();
      await page.getByTestId('common-cancel-3').click();
      await field.waitFor({ state: 'hidden' });
      await page.getByText(original, { exact: true }).waitFor();
      await page.screenshot({ path: evidence + '/cockpit-after-cancel.png' });
      assert.deepEqual(await read(textRoute), before);
      assert.deepEqual(await read(route + '/history'), historyBefore);
      const end = Date.now();
      const writes = readFileSync(runtime + '/engine.private.log', 'utf8').split('\n').filter(line => {
        try {
          const event = JSON.parse(line);
          return event.module === 'http' && event.action === 'request.completed' && event.method === 'PUT'
            && event.path === textRoute && Date.parse(event.ts) >= start && Date.parse(event.ts) <= end;
        } catch { return false; }
      });
      observe({ surface: 'Engine journal', cancelledWriteCount: writes.length, start, end });
      assert.deepEqual(writes, []);
      const again = await edit();
      const reopened = await again.inputValue();
      observe({ surface: 'Cockpit', step: 'reopen after Cancel', original, unsaved: rejected, reopened });
      await page.screenshot({ path: evidence + '/cockpit-reopened-editor.png', animations: 'disabled' });
      await again.fill(replacement);
      const saved = page.waitForResponse(response => routeOf(response.url()) === textRoute &&
        response.request().method() === 'PUT');
      await page.getByTestId('kn-save-2').click();
      assert.equal((await saved).status(), 200);
      await again.waitFor({ state: 'hidden' });
      await page.getByText(replacement, { exact: true }).waitFor();
      await page.screenshot({ path: evidence + '/cockpit-after-save.png' });
      const after = await read(textRoute);
      assert.notEqual(after.version, before.version);
      assert.equal(after.documents[0].content, replacement);
      const historyAfter = await read(route + '/history');
      assert.equal(historyAfter.items.length, historyBefore.items.length + 1);
      assert.equal(reopened, original, 'Reopening after Cancel must show the saved Markdown');
    });
  });

  await run('knowledge-reader-reopens-source-search-after-engine-restart', async () => {
    assert.equal(process.env.QA_KNOWLEDGE_RESTART, '1');
    const tags = ['restart-durability'];
    const old = 'cranberrystockcode';
    const current = 'mentholstockcode';
    const source = await inline({ name: 'Synthetic restart guide', content: old, tags });
    const route = sources + '/' + source.id + '/content';
    const before = await owner(route);
    const search = (q, key) => ok('GET', sources + '/search?' + new URLSearchParams({ q, tags: tags[0] }), { key });
    const exact = (reply, term) => reply.hits.filter(hit => hit.snippet.includes(term)).map(hit => hit.knowledge_source_id);
    assert.deepEqual(exact(await search(old, member), old), [source.id]);
    const saved = await ok('PUT', route, { body: {
      expected_version: before.version, path: before.documents[0].path, content: current,
    } });
    assert.notEqual(saved.version, before.version);
    assert.deepEqual(exact(await search(current, member), current), [source.id]);
    writeFileSync(runtime + '/knowledge-restart.request', 'restart isolated signed Engine\n');
    const file = runtime + '/knowledge-restart.response';
    for (let i = 0; !existsSync(file) && i < 220; i++) await delay(500);
    assert.ok(existsSync(file), 'Supervisor did not acknowledge the restart');
    const restart = JSON.parse(readFileSync(file));
    observe({ surface: 'Supervisor', restart });
    assert.notEqual(restart.previous_pid, restart.replacement_pid);
    assert.equal(restart.previous_exit, 0);
    assert.deepEqual((await ok('GET', '/ready')).checks.lifecycle, 'pass');
    assert.deepEqual(exact(await search(current, editor), current), [source.id]);
    assert.deepEqual(exact(await search(old, editor), old), []);
    assert.deepEqual(await ok('GET', route, { key: editor }), saved);
  });

  await run('knowledge-reader-finds-punctuated-source-name-in-cockpit', async () => {
    const named = 'R&D + Grüße';
    const control = 'R&D Grüße';
    const text = 'Synthetic punctuation destination.';
    const expected = await inline({ name: named, slug: 'punctuated-guide', content: text });
    const other = await inline({ name: control, slug: 'plain-guide', content: 'Synthetic near match.' });
    await browserCase(member, async page => {
      const listResponse = page.waitForResponse(response => routeOf(response.url()) === sources &&
        response.request().method() === 'GET');
      await page.goto(base + '/cockpit/knowledge');
      assert.equal((await listResponse).status(), 200);
      const target = page.getByRole('row', { name: named, exact: true });
      const sibling = page.getByRole('row', { name: control, exact: true });
      await target.waitFor();
      await sibling.waitFor();
      const field = page.getByTestId('kn-search');
      await field.fill(named);
      await sibling.waitFor({ state: 'hidden' });
      assert.equal(await target.count(), 1);
      await page.screenshot({ path: evidence + '/cockpit-punctuated-source-search.png' });
      await target.click();
      await page.waitForURL('**/cockpit/knowledge/' + expected.id);
      await page.getByText(text, { exact: true }).waitFor();
      const snapshot = await ok('GET', sources + '/' + expected.id + '/content', { key: editor });
      const independentSibling = await ok('GET', sources + '/' + other.id + '/content', { key: editor });
      assert.equal(snapshot.knowledge_source_id, expected.id);
      assert.equal(snapshot.documents[0].content, text);
      assert.equal(independentSibling.documents[0].content, 'Synthetic near match.');
    });
  });

  await run('knowledge-mcp-reader-matches-category-to-http-catalog', async () => {
    const category = 'terminal-handbooks';
    const other = 'stock-handbooks';
    const add = (name, c) => inline({ name, content: 'Synthetic handbook.',
      category: c, description: 'Reference for ' + name });
    const target = await add('Terminal routing guide', category);
    const second = await add('Terminal parking guide', category);
    const sibling = await add('Stock labeling guide', other);
    let session, protocol, id = 0;
    async function rpc(method, params, notification = false) {
      const requestId = notification ? undefined : ++id;
      const response = await fetch(base + '/mcp', {
        method: 'POST', signal: AbortSignal.timeout(20000),
        headers: { Authorization: 'Bearer ' + member, 'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream', ...(session ? { 'Mcp-Session-Id': session } : {}),
          ...(protocol ? { 'MCP-Protocol-Version': protocol } : {}) },
        body: JSON.stringify({ jsonrpc: '2.0', id: requestId, method, params }),
      });
      session ||= response.headers.get('mcp-session-id');
      record('POST', '/mcp', response.status);
      if (notification) {
        assert.equal(response.status, 202);
        observe({ surface: 'MCP', method, status: response.status });
        return;
      }
      assert.equal(response.status, 200);
      const body = await response.text();
      const result = response.headers.get('content-type')?.includes('text/event-stream')
        ? body.split('\n').filter(line => line.startsWith('data:')).map(line => JSON.parse(line.slice(5)))
          .find(envelope => envelope.id === requestId)
        : JSON.parse(body);
      observe({ surface: 'MCP', method, params, status: response.status, result });
      assert.equal(result?.id, requestId);
      assert.ok(!result.error, JSON.stringify(result.error));
      return result.result;
    }
    protocol = (await rpc('initialize', { protocolVersion: '2025-03-26', capabilities: {},
      clientInfo: { name: 'SubKit QA knowledge', version: '1.0' } })).protocolVersion;
    await rpc('notifications/initialized', undefined, true);
    const tool = 'list_knowledge_sources';
    const tools = await rpc('tools/list', {});
    assert.ok(tools.tools.some(entry => entry.name === tool && entry.inputSchema.properties?.category));
    async function filtered(c) {
      const result = await rpc('tools/call', { name: tool, arguments: { category: c } });
      assert.ok(!result.isError, JSON.stringify(result.content));
      const payload = result.structuredContent ?? JSON.parse(result.content.find(item => item.type === 'text').text);
      return payload.data ?? payload;
    }
    const selected = await filtered(category);
    const control = await filtered(other);
    const http = await ok('GET', sources + '?' + new URLSearchParams({ category }), { key: editor });
    const summary = rows => rows.map(({ id, category, description }) => ({ id, category, description }))
      .toSorted((a, b) => a.id.localeCompare(b.id));
    assert.deepEqual(summary(selected.sources), summary(http.items));
    assert.deepEqual(selected.sources.map(source => source.id).sort(), [target.id, second.id].sort());
    assert.deepEqual(control.sources.map(source => source.id), [sibling.id]);
  });
}
