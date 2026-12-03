import test from 'node:test';
import assert from 'node:assert/strict';
import { attentionRequests, sseFrames } from './timeline.mjs';

test('sseFrames splits complete frames and keeps the unfinished rest', () => {
  const parsed = sseFrames('event: hello\ndata: {}\n\nid: 7\nevent: connector.updated\ndata: {"a":1}\n\nevent: connector.upd');
  assert.deepEqual(parsed.frames, [{ event: 'hello', id: null, data: '{}' }, { event: 'connector.updated', id: '7', data: '{"a":1}' }]);
  assert.equal(parsed.rest, 'event: connector.upd');
});

test('sseFrames accepts CRLF and comment lines', () => {
  const parsed = sseFrames(': ping\r\n\r\nevent: task.updated\r\ndata: x\r\n\r\n');
  assert.deepEqual(parsed.frames.map(f => f.event), [null, 'task.updated']);
  assert.equal(parsed.rest, '');
});

test('attentionRequests counts the session’s GET /v1/attention in the window from the Engine log', () => {
  const prefix = '/cockpit/i/abc/api';
  const line = (ts, method, path) => JSON.stringify({ ts, action: 'request.completed', method, path, status: 200 });
  const lines = [
    line('2026-11-28T01:00:01.000Z', 'GET', prefix + '/v1/attention'),
    line('2026-11-28T01:00:02.000Z', 'GET', '/v1/attention'),
    line('2026-11-28T01:00:03.000Z', 'POST', prefix + '/v1/attention/snooze'),
    line('2026-11-28T01:00:09.000Z', 'GET', prefix + '/v1/attention'),
    line('2026-11-28T01:00:04.000Z', 'GET', prefix + '/v1/attention?x=1'),
    'not json',
  ];
  const from = Date.parse('2026-11-28T01:00:00.000Z');
  const to = Date.parse('2026-11-28T01:00:05.000Z');
  assert.equal(attentionRequests(lines, prefix, from, to).length, 2);
});

test('the frame and attention request times use the same Chromium network clock', async () => {
  const { EventEmitter } = await import('node:events');
  const { watchOverviewNetwork } = await import('./timeline.mjs');
  const cdp = new EventEmitter();
  cdp.send = async method => method === 'Network.streamResourceContent'
    ? { bufferedData: Buffer.from('event: hello\ndata: {}\n\n').toString('base64') } : {};
  const { events, fetches } = await watchOverviewNetwork(cdp);
  const request = (id, path, timestamp) => cdp.emit('Network.requestWillBeSent', {
    requestId: id, request: { method: 'GET', url: 'http://127.0.0.1' + path }, timestamp, wallTime: 1000 + timestamp,
  });
  request('s', '/v1/cockpit/events/stream', 100);
  cdp.emit('Network.responseReceived', { requestId: 's', timestamp: 100, response: { status: 200 } });
  await new Promise(resolve => setImmediate(resolve));
  for (const [timestamp, part] of [[101, 'id: 42\nevent: connector.'], [101.01, 'updated\ndata: {}\n\n']]) {
    cdp.emit('Network.dataReceived', { requestId: 's', timestamp, data: Buffer.from(part).toString('base64') });
  }
  request('f', '/v1/attention', 101.46);
  assert.deepEqual(events.filter(e => e.event === 'connector.updated'), [{ t: 1101010, event: 'connector.updated', id: '42' }]);
  assert.deepEqual(fetches, [1101460]);
});

test('sub-millisecond quiet intervals use the monotonic clock across requests', async () => {
  const { EventEmitter } = await import('node:events');
  const { watchOverviewNetwork } = await import('./timeline.mjs');
  const cdp = new EventEmitter();
  cdp.send = async () => ({ bufferedData: '' });
  const { events, fetches } = await watchOverviewNetwork(cdp);
  cdp.emit('Network.requestWillBeSent', { requestId: 'stream', timestamp: 10, wallTime: 1010,
    request: { method: 'GET', url: 'http://127.0.0.1/v1/cockpit/events/stream' } });
  cdp.emit('Network.responseReceived', { requestId: 'stream', timestamp: 10, response: { status: 200 } });
  await new Promise(resolve => setImmediate(resolve));
  cdp.emit('Network.dataReceived', { requestId: 'stream', timestamp: 11,
    data: Buffer.from('event: connector.updated\nid: 1\ndata: {}\n\n').toString('base64') });
  // Chrome's monotonic interval is 449.99 ms even if UTC is corrected during the run.
  cdp.emit('Network.requestWillBeSent', { requestId: 'attention', timestamp: 11.44999, wallTime: 1011.5,
    request: { method: 'GET', url: 'http://127.0.0.1/v1/attention' } });
  const quiet = fetches[0] - events[0].t;
  assert.ok(quiet > 449.98 && quiet < 450, 'measured ' + quiet + ' ms');
});
