import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as pause } from 'node:timers/promises';
import { chromium } from 'playwright';
import { Client } from '../exploratory/mcp-member-task/client.mjs';
import { browserReceipt, call, finish, journey, mcpReceipt, member, setup, threads } from './common.mjs';

const { QA_BASE: base, QA_RESULTS: out } = process.env;
const admin = await setup();
await call('/v1/settings/server.public_base_url', { key: admin, method: 'PUT', status: 200, body: { value: base } });

async function author(person) {
  const key = await person.credential('Assistant authoring session', ['*', 'mcp:authoring']);
  const client = new Client(base, 'authoring member', key, { push: mcpReceipt }, randomUUID);
  await client.initialize();
  await client.refresh();
  return client;
}

async function settle(client, id) {
  const end = Date.now() + 25000;
  do {
    const receipt = await client.call('conversation_get', { conversation_id: id });
    const data = receipt.data ?? receipt;
    if (data.status !== 'working') return data;
    await pause(250);
  } while (Date.now() < end);
  throw Error('The built-in model turn did not settle');
}

async function signIn(page, key) {
  await page.goto(base);
  await page.getByTestId('auth-provider-api-key').click();
  const field = page.locator('input[name=api_key]');
  await field.fill(key);
  await Promise.all([page.waitForURL(/\/cockpit/), field.locator('xpath=ancestor::form').locator('button[type=submit]').click()]);
  const skip = page.getByTestId('setup-skip');
  if (await skip.waitFor({ timeout: 2000 }).then(() => true, () => false)) await skip.click();
}

await journey('chat-mcp-review-keeps-selection-after-http-followup', async observed => {
  const person = await member('mcp-review-followup');
  const { writer, reader } = person;
  const notes = [];
  for (const title of ['Follow-up North', 'Follow-up South']) {
    notes.push(await call('/v1/intake/items', { key: writer, method: 'POST', status: 201, body: {
      title, client_request_id: randomUUID(), captured_at: new Date().toISOString(), category: 'handoff',
      body: 'Synthetic note ' + title,
    } }));
  }
  const client = await author(person);
  const started = await client.call('conversation_start', { message: 'Review the selected synthetic note.',
    intake_item_ids: [notes[0].id] });
  const id = (started.data ?? started).conversation_id;
  assert.ok(id);
  observed.mcp_terminal = (await settle(client, id)).status;
  const fetchChat = () => call(threads + '/' + id, { key: reader, status: 200 });
  const before = await fetchChat();
  assert.deepEqual(before.draft.session.intake_item_ids, [notes[0].id]);
  assert.equal(before.draft.session.intake_review_locked, true);
  const msg = 'Please consider the second note as well: ' + notes[1].title + ' (' + notes[1].id + ').';
  const reply = await call(threads + '/' + id + '/messages', { key: writer, method: 'POST', body: { message: msg } });
  observed.followup_status = reply.status;
  const after = await fetchChat();
  const other = await call('/v1/intake/items/' + notes[1].id, { key: reader, status: 200 });
  observed.selected = notes[0].id;
  observed.other_note = other.id;
  observed.persisted_ids = after.draft.session.intake_item_ids;
  observed.still_locked = after.draft.session.intake_review_locked;
  observed.followup_saved = after.messages.some(message => message.role === 'user' &&
    message.parts.some(part => part.type === 'text' && part.text === msg));
  return reply.status === 200 && after.conversation.id === id && observed.followup_saved &&
    observed.still_locked === true && JSON.stringify(observed.persisted_ids) === JSON.stringify([notes[0].id]) &&
    other.id === notes[1].id;
});

await journey('chat-mcp-declines-task-save-and-retries-with-new-approval', async observed => {
  const person = await member('assistant-task-approval');
  const { reader } = person;
  const client = await author(person);
  const name = 'Synthetic evening stock review';
  const goal = 'Calculate the synthetic stock tally.';
  const done = 'Show the sum of three synthetic stock entries.';
  const args = { name, goal, done_when: done, plan: { title: name, goal, cancelled: false, completion_step_id: null,
    steps: [{ id: 'tally', label: 'Calculate tally', depends_on: [], evidence_ids: [], note: null,
      progress: 'open', next_action: null, criterion: { kind: 'assessment', description: done, result: null } }] } };
  const tasks = async () => (await call('/v1/tasks', { key: reader, status: 200 })).items.filter(item => item.name === name);
  const adminTasks = async () => (await call('/v1/tasks?owner_id=' + person.id,
    { key: admin, status: 200 })).items.filter(item => item.name === name);
  assert.deepEqual(await tasks(), []);
  assert.deepEqual(await adminTasks(), []);
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  try {
    const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(12000);
    await signIn(page, reader);
    async function decide(pending, label, heading) {
      assert.equal(pending.status, 'needs_confirm');
      assert.equal(typeof pending.approval_url, 'string');
      const url = new URL(pending.approval_url, base);
      assert.equal(url.origin, base);
      await page.goto(url.href);
      await page.getByRole('button', { name: label, exact: true }).waitFor();
      const action = page.waitForResponse(response => response.request().method() === 'POST' &&
        new URL(response.url()).pathname === '/v1/tool-approvals/decide');
      await page.getByRole('button', { name: label, exact: true }).click();
      await browserReceipt(await action);
      await page.getByRole('heading', { name: heading, exact: true }).waitFor();
    }
    const first = await client.call('save_task', args);
    observed.before_decline = (await tasks()).length;
    await decide(first, 'Decline', 'Declined');
    await page.screenshot({ path: out + '/task-save-declined.png', animations: 'disabled' });
    const rejected = await client.call('confirm_tool_call', { tool: 'save_task', confirm_id: first.tool_call_id }, { includeProtocolStatus: true });
    observed.declined = { protocol_error: rejected.protocol_error, code: rejected.error_code ?? rejected.code };
    observed.after_decline = (await tasks()).length;
    observed.admin_after_decline = (await adminTasks()).length;
    const second = await client.call('save_task', args);
    observed.before_allow = (await tasks()).length;
    assert.notEqual(second.tool_call_id, first.tool_call_id);
    await decide(second, 'Allow once', 'Allowed once');
    await page.screenshot({ path: out + '/task-save-allowed.png', animations: 'disabled' });
    const allowed = await client.call('confirm_tool_call', { tool: 'save_task', confirm_id: second.tool_call_id });
    observed.allowed = { ok: allowed.ok, code: allowed.error_code, task_id: allowed.data?.task_id };
    observed.after_allow = (await tasks()).map(item => item.id);
    observed.admin_after_allow = (await adminTasks()).map(item => item.id);
    if (allowed.data?.task_id) observed.runs = (await call('/v1/tasks/' + allowed.data.task_id + '/runs', { key: reader, status: 200 })).items.length;
    return observed.before_decline === 0 && rejected.protocol_error === true && observed.declined.code === 'approval_declined' &&
      observed.after_decline === 0 && observed.admin_after_decline === 0 && observed.before_allow === 0 &&
      allowed.ok === true && JSON.stringify(observed.after_allow) === JSON.stringify([allowed.data.task_id]) &&
      JSON.stringify(observed.admin_after_allow) === JSON.stringify([allowed.data.task_id]) && observed.runs === 0;
  } finally {
    await browser.close();
  }
});
finish();
