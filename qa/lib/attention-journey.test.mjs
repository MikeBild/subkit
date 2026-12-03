import test from 'node:test';
import assert from 'node:assert/strict';
import { attentionItem, deprecationEvent, isTerminal, rowByName, settledReading } from './attention-journey.mjs';

test('deprecationEvent finds the Engine log line of this connector and keeps connector_id and sunset', () => {
  const lines = [
    'not json',
    JSON.stringify({ action: 'connector.endpoint.deprecated', connector_id: 'other', sunset: 'x' }),
    JSON.stringify({ action: 'request.completed', connector_id: 'c-1' }),
    JSON.stringify({ ts: '2026-11-28T01:00:00Z', action: 'connector.endpoint.deprecated', connector_id: 'c-1', sunset: 'Fri, 10 Mar 2028 00:00:00 GMT', step_id: 's' }),
  ];
  assert.deepEqual(deprecationEvent(lines, 'c-1'), { connector_id: 'c-1', sunset: 'Fri, 10 Mar 2028 00:00:00 GMT' });
  assert.equal(deprecationEvent(lines, 'c-2'), null);
});

test('deprecationEvent keeps a null sunset when the header was missing', () => {
  const lines = [JSON.stringify({ action: 'connector.endpoint.deprecated', connector_id: 'c-3', sunset: null })];
  assert.deepEqual(deprecationEvent(lines, 'c-3'), { connector_id: 'c-3', sunset: null });
});

test('attentionItem reads connector:<id> from items, never from snoozed', () => {
  const body = { items: [{ id: 'connector:a', class: 'decide' }], snoozed: [{ id: 'connector:b' }] };
  assert.deepEqual(attentionItem(body, 'a'), { id: 'connector:a', class: 'decide' });
  assert.equal(attentionItem(body, 'b'), null);
  assert.equal(attentionItem(null, 'a'), null);
});

test('rowByName picks the Cockpit row whose link text is exactly the connector name', () => {
  const rows = [{ name: 'QA-12 retiring 10', text: 'a' }, { name: 'QA-12 retiring 1', text: 'b' }];
  assert.equal(rowByName(rows, 'QA-12 retiring 1').text, 'b');
  assert.equal(rowByName(rows, 'QA-12'), null);
});

test('isTerminal ends the polling only on a settled execution', () => {
  assert.deepEqual(['queued', 'pending', 'running', 'succeeded', 'failed'].map(isTerminal), [false, false, false, true, true]);
});

test('settledReading waits for a loaded overview and two equal readings with the target in place', () => {
  const placed = state => state.list.includes('A');
  const loaded = { loaded: true, state: { badge: 1, list: ['A'] } };
  // A half-rendered page (list not loaded yet) never counts, even when the target looks placed.
  assert.equal(settledReading(loaded, { loaded: false, state: { badge: 1, list: ['A'] } }, placed), false);
  // The first reading alone is not enough: the Cockpit may still be rendering.
  assert.equal(settledReading(null, loaded, placed), false);
  // Two equal loaded readings with the target placed settle the step.
  assert.equal(settledReading(loaded, { loaded: true, state: { badge: 1, list: ['A'] } }, placed), true);
  // A change between the readings (badge caught up later) is not settled yet.
  assert.equal(settledReading({ loaded: true, state: { badge: 0, list: ['A'] } }, loaded, placed), false);
  // The target not where the step put it is not settled.
  assert.equal(settledReading({ loaded: true, state: { badge: 0, list: [] } }, { loaded: true, state: { badge: 0, list: [] } }, placed), false);
});

test('a badge reading opens collapsed navigation and restores the list for the next action', async () => {
  const { openOverviewNavigation } = await import('./attention-journey.mjs');
  let open = false;
  let closing = false;
  const page = {
    getByTestId(id) {
      if (id === 'sidebar-trigger') return {
        getAttribute: async () => String(open), click: async () => { open = true; },
      };
      assert.equal(id, 'nav-overview');
      return { isVisible: async () => open, waitFor: async ({ state }) => {
        if (state === 'hidden' && closing) open = false;
        assert.equal(open, state === 'visible');
      } };
    },
    keyboard: { press: async key => { assert.equal(key, 'Escape'); closing = true; } },
  };
  const restore = await openOverviewNavigation(page);
  assert.equal(open, true);
  await restore();
  assert.equal(open, false);
});

test('opening the work-account chooser waits for the configured provider revision to apply', async () => {
  const { revisionApplied } = await import('./attention-journey.mjs');
  const log = ['{"action":"revision.applied","revision":3}', '{"action":"revision.saved","revision":4}'];
  assert.equal(revisionApplied(log, 4), false);
  assert.equal(revisionApplied([...log, '{"action":"revision.applied","revision":4}'], 4), true);
});
