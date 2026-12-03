import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { chromium } from 'playwright';
import { browserReceipt, call, finish, journey, member, setup, threads } from './common.mjs';

const { QA_BASE: base, QA_RESULTS: out } = process.env;
const admin = await setup();
const create = async (key, title) => (await call(threads, { key, method: 'POST', body: { title }, status: 201 })).conversation;
const detail = (key, id) => call(threads + '/' + id, { key, status: 200 });
const send = (key, id, message) => call(threads + '/' + id + '/messages', {
  key, method: 'POST', body: { message }, status: 200,
});
const text = message => message.parts.filter(p => p.type === 'text').map(p => p.text).join('');

await journey('chat-member-reopen-explicit-compaction-summary', async observed => {
  const { writer, reader } = await member('compact-history');
  const chat = await create(writer, 'Compact synthetic dispatch');
  const older = 'Older note contains the amber dispatch marker.';
  const recent = 'Current note has the green delivery marker.';
  await send(writer, chat.id, older);
  await send(writer, chat.id, recent);
  const prior = await detail(reader, chat.id);
  assert.ok(prior.messages.some(m => m.role === 'user' && text(m) === recent));
  const sibling = await create(writer, 'Unaffected compaction control');
  await send(writer, sibling.id, 'Control thread with a separate note.');
  const compaction = await call(threads + '/' + chat.id + '/compact', {
    key: writer, method: 'POST', body: { keep_last: 1 },
  });
  const reopened = await detail(reader, chat.id);
  const siblingDetail = await detail(reader, sibling.id);
  observed.status = compaction.status;
  observed.summary = compaction.body?.summary;
  observed.collapsed = compaction.body?.messages_collapsed;
  observed.reopened_summary = reopened.messages.some(message => text(message) === observed.summary);
  observed.sibling_summary = siblingDetail.messages.some(message => text(message) === observed.summary);
  observed.latest_message_present = reopened.messages.some(m => m.role === 'user' && text(m) === recent);
  const audit = await call('/v1/audit-log?action=conversation.compacted&resource_id=' + chat.id, { key: admin, status: 200 });
  observed.audit = audit.items.map(row => ({ action: row.action, resource_id: row.resource_id, metadata: row.metadata }));
  const continuation = 'Follow-up after compaction: blue label.';
  await send(writer, chat.id, continuation);
  const after = await detail(reader, chat.id);
  observed.continued = after.messages.some(m => m.role === 'user' && text(m) === continuation);
  return observed.status === 200 && observed.collapsed > 0 && Boolean(observed.summary) &&
    observed.reopened_summary && !observed.sibling_summary && observed.latest_message_present &&
    observed.audit.some(row => row.resource_id === chat.id) && observed.continued;
});

await journey('chat-member-finds-task-run-only-via-task', async observed => {
  const { writer, reader } = await member('task-chat-history');
  const ordinary = await create(writer, 'Ordinary handoff · control');
  await send(writer, ordinary.id, 'This ordinary handoff belongs in Chat history.');
  const goal = 'Review the synthetic stock tally.';
  const task = await call('/v1/tasks', { key: writer, method: 'POST', status: 201, body: {
    name: 'Stock tally task control', goal, done_when: 'Report the tally',
    plan: { title: 'Stock tally', goal, cancelled: false, completion_step_id: null,
      steps: [{ id: 'review', label: 'Review the tally', depends_on: [], evidence_ids: [], note: null,
        progress: 'open', next_action: null, criterion: { kind: 'assessment', description: 'Tally reviewed', result: null },
      }] },
    bindings: { workflow_ids: [], connector_ids: [], skill_slugs: [], web_search: false }, environment: 'dev',
  } });
  assert.deepEqual((await call('/v1/tasks/' + task.id + '/runs', { key: reader, status: 200 })).items, []);
  const run = await call('/v1/tasks/' + task.id + '/runs', { key: writer, method: 'POST', status: 201 });
  assert.ok(run.conversation_id && run.conversation_id !== ordinary.id);
  const runChat = await detail(reader, run.conversation_id);
  const runList = await call('/v1/tasks/' + task.id + '/runs', { key: reader, status: 200 });
  assert.ok(runList.items.some(item => item.id === run.id && item.conversation_id === run.conversation_id));
  const browser = await chromium.launch({ executablePath: '/usr/bin/chromium' });
  try {
    const page = await browser.newPage({ locale: 'en-US', viewport: { width: 1440, height: 900 } });
    page.setDefaultTimeout(12000);
    await page.goto(base);
    await page.getByTestId('auth-provider-api-key').click();
    const field = page.locator('input[name=api_key]');
    await field.fill(reader);
    await Promise.all([page.waitForURL(/\/cockpit/), field.locator('xpath=ancestor::form').locator('button[type=submit]').click()]);
    const skip = page.getByTestId('setup-skip');
    if (await skip.waitFor({ timeout: 2000 }).then(() => true, () => false)) await skip.click();
    const conversations = page.waitForResponse(r => new URL(r.url()).pathname === threads && r.status() === 200);
    await page.goto(base + '/cockpit/chat');
    const reply = await conversations;
    await browserReceipt(reply);
    const list = page.getByTestId('conversation-list');
    if (!(await list.isVisible())) await page.getByTestId('conversation-list-trigger').click();
    await list.getByRole('button', { name: ordinary.title, exact: true }).waitFor();
    observed.normal_titles = await list.getByRole('button').allTextContents();
    observed.task_chat_title = runChat.conversation.title;
    observed.task_chat_id = run.conversation_id;
    observed.list_has_task_chat = await list.getByRole('button', { name: observed.task_chat_title, exact: true }).count() > 0;
    await page.screenshot({ path: out + '/normal-chat-list.png', animations: 'disabled' });
    await page.goto(base + '/cockpit/tasks/' + task.id);
    await page.getByRole('tab', { name: 'Runs', exact: true }).click();
    await page.getByTestId('task-runs').getByText(/by hand/i).first().click();
    const chatResponse = page.waitForResponse(r => new URL(r.url()).pathname === threads + '/' + run.conversation_id);
    await page.getByTestId('task-run-open').click();
    await page.waitForURL(url => url.pathname.endsWith('/' + run.conversation_id));
    await browserReceipt(await chatResponse);
    observed.opened_path = new URL(page.url()).pathname;
    await page.screenshot({ path: out + '/opened-task-chat.png', animations: 'disabled' });
    return !observed.list_has_task_chat && observed.opened_path === '/cockpit/chat/' + run.conversation_id;
  } finally {
    await browser.close();
  }
});

await journey('chat-inbox-note-preserves-offset-capture-time', async observed => {
  const { writer, reader } = await member('offset-note');
  const offset = '2026-10-25T02:30:00+02:00';
  const utc = '2026-10-25T00:30:00.000Z';
  const markdown = '**Übergabe**\n\n東京 — Rückfrage offen.\n';
  const post = (capture, title) => call('/v1/intake/items', { key: writer, method: 'POST', body: {
    client_request_id: randomUUID(), captured_at: capture, body: markdown, title,
  } });
  const control = await post(utc, 'UTC control');
  assert.equal(control.status, 201);
  const controlRead = await call('/v1/intake/items/' + control.body.id, { key: reader, status: 200 });
  assert.equal(Date.parse(controlRead.original_snapshot.captured_at), Date.parse(utc));
  const title = 'Zeitumstellung · 東京';
  const note = await post(offset, title);
  observed.status = note.status;
  observed.reason = note.body?.code ?? null;
  if (note.status !== 201) {
    const inventory = await call('/v1/intake/items', { key: reader, status: 200 });
    observed.persisted_titles = inventory.items.map(item => item.title);
    observed.control_capture = controlRead.original_snapshot.captured_at;
    return false;
  }
  const saved = await call('/v1/intake/items/' + note.body.id, { key: reader, status: 200 });
  observed.title = saved.title;
  observed.body = saved.body;
  observed.snapshot = saved.original_snapshot;
  observed.control_capture = controlRead.original_snapshot.captured_at;
  return saved.title === title && saved.body === markdown.trimEnd() &&
    Date.parse(saved.original_snapshot.captured_at) === Date.parse(utc) && !saved.original_snapshot.source_url;
});
finish();
