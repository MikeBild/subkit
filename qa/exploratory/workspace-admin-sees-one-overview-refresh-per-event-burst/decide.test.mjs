// Mutation check (spec quality rule) and single deviations for the pure verdict of
// workspace-admin-sees-one-overview-refresh-per-event-burst (QA-12 AC-4), on synthetic timelines
// that behave as the spec promises. Live variant: QA_FLIP_EXPECTATION=1 bash local.sh <results>.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { EXPECTATION, FLIPPED, decide, revisits } from './decide.mjs';

// Burst: 24 events between t=10000 and t=10600; one fetch at 11100 (500 ms after the last event).
// Stream: events every 200 ms from 14000 to 19200; fetches at 16000 and 18000 (2 s apart) and one trailing fetch at 20300 after it went quiet.
function promised() {
  const burst = Array.from({ length: 24 }, (_, i) => 10000 + i * 26);
  const stream = Array.from({ length: 27 }, (_, i) => 14000 + i * 200);
  return {
    phases: { burst: { start: 9900, end: 13900 }, stream: { start: 13900, end: 21000 } },
    burst_sent: 24,
    events: [...burst, ...stream].map((t, i) => ({ t, event: 'connector.updated', id: String(i + 1) })),
    fetches: [11100, 16000, 18000, 20300],
    before_count: 2,
    badge: Array.from({ length: 223 }, (_, i) => ({ t: 9900 + i * 50, v: i < 26 ? 2 : 3 })),
    final: { badge: 3, list: ['A', 'B', 'C'] },
    readback: { count: 3, names: ['A', 'B', 'C'] },
    engine_log_fetches: 4,
    fetch_statuses: [200, 200, 200, 200],
    engine_log_statuses: [200, 200, 200, 200],
  };
}

test('the promised timeline passes and fails with the main expectation flipped', () => {
  const verdict = decide(promised(), EXPECTATION);
  assert.equal(verdict.status, 'passed', JSON.stringify(verdict.deviation));
  const flipped = decide(promised(), FLIPPED);
  assert.equal(flipped.status, 'failed');
  assert.match(flipped.deviation.row, /^AC-4 B-1 /);
});

test('the signed release observation passes normally and fails with the main expectation flipped', () => {
  const { observed } = JSON.parse(readFileSync(new URL('./fixtures/observed-v13.4.0.json', import.meta.url)));
  const normal = decide(observed);
  assert.equal(normal.status, 'passed', JSON.stringify(normal.deviation));
  assert.match(decide(observed, FLIPPED).deviation.row, /^AC-4 B-1/);
});

test('revisits finds a value shown again after the badge had moved on', () => {
  assert.deepEqual(revisits([3, 3, 2, 2, 1]), []);
  assert.deepEqual(revisits([3, 2, 3, 2]), [3, 2]);
  assert.deepEqual(revisits([null, 2, null]), []);
});

const deviations = [
  // Round-2 acceptance S-11: a counted refresh that failed is no refresh.
  ['the last in-stream refresh answered 500 in the browser and the Engine log', o => { o.fetch_statuses[3] = 500; o.engine_log_statuses[3] = 500; }, /^AC-4 H-1 /],
  ['a refresh answered 500 only in the Engine log', o => { o.engine_log_statuses[1] = 500; }, /^AC-4 H-1 /],
  ['a refresh never got a response', o => { o.fetch_statuses[0] = 'failed'; }, /^AC-4 H-1 /],
  ['the browser recorded no statuses', o => { delete o.fetch_statuses; }, /^AC-4 H-1 /],
  ['the Engine log statuses were not recorded', o => { delete o.engine_log_statuses; }, /^AC-4 H-1 /],
  ['the burst was not real (too few events)', o => { o.events = o.events.slice(10); }, /^AC-4 N-1 /],
  ['one sent frame missing even though 23 arrived', o => { o.events.shift(); }, /^AC-4 N-1 /],
  ['delivery counted the same frame twice', o => { o.events[0].id = o.events[1].id; }, /^AC-4 N-1 /],
  ['the burst spread over more than 1 s', o => { o.events[23].t = 11200; o.fetches[0] = 11800; }, /^AC-4 N-1 /],
  ['two fetches for one burst', o => { o.fetches.splice(1, 0, 11300); }, /^AC-4 B-1 /],
  ['no fetch after the burst', o => { o.fetches.shift(); }, /^AC-4 B-1 /],
  ['the fetch came before the burst went quiet', o => { o.fetches[0] = 10700; }, /^AC-4 B-2 /],
  ['fetch 449 ms after the burst', o => { o.fetches[0] = o.events[23].t + 449; }, /^AC-4 B-2 /],
  ['a short stream with enough frames', o => { o.events.slice(24).forEach((event, i) => { event.t = 14000 + i; }); }, /^AC-4 C-1 /],
  ['a gap long enough for quiet in the stream', o => { o.events.splice(30, 2); }, /^AC-4 C-1 /],
  ['two in-stream fetches 1999 ms apart', o => { o.fetches[2] = 17999; }, /^AC-4 C-1 /],
  ['two fetches within 2 s of the stream', o => { o.fetches.splice(2, 0, 16500); }, /^AC-4 C-1 /],
  ['a second fetch right after the stream went quiet', o => { o.fetches.push(20600); }, /^AC-4 C-1 /],
  ['a fetch inside the stream 1.2 s after the previous one', o => { o.fetches.splice(3, 0, 17200); }, /^AC-4 C-1 /],
  ['the badge went back to an older value', o => { o.badge[40].v = 2; }, /^AC-4 F-1 /],
  ['only one badge sample', o => { o.badge = o.badge.slice(0, 1); }, /^AC-4 F-1 /],
  ['51 ms sample gap', o => { o.badge[11].t++; }, /^AC-4 F-1 /],
  ['missing end of sampling', o => { o.badge = o.badge.slice(0, 40); }, /^AC-4 F-1 /],
  ['missing beginning of sampling', o => { o.badge = o.badge.slice(2); }, /^AC-4 F-1 /],
  ['unreadable mobile badge', o => { o.badge[40].v = null; }, /^AC-4 F-1 /],
  ['no actual change of count', o => { o.badge.forEach(s => { s.v = 3; }); }, /^AC-4 F-1 /],
  ['the final read returns to the old value', o => { o.final.badge = 2; o.readback.count = 2; }, /^AC-4 F-1 /],
  ['the final badge differs from the readback', o => { o.readback.count = 2; }, /^AC-4 R-1 /],
  ['the final list differs from the readback', o => { o.final.list = []; }, /^AC-4 R-1 /],
  ['the Engine log counts another number of fetches', o => { o.engine_log_fetches = 6; }, /^AC-4 L-1 /],
];
for (const [name, mutate, expected] of deviations) {
  test(`a single deviation fails at its own row: ${name}`, () => {
    const observed = promised();
    mutate(observed);
    const verdict = decide(observed);
    assert.equal(verdict.status, 'failed');
    assert.match(verdict.deviation.row, expected);
  });
}

test('the capture reports the actual largest gap including both ends of the window', async () => {
  const { sampleCoverage } = await import('./decide.mjs');
  const samples = [20, 45, 67, 95].map(t => ({ t, v: 3 }));
  assert.deepEqual(sampleCoverage(samples, 0, 145), { complete: true, samples: 4, maximum_gap_ms: 50 });
  assert.deepEqual(sampleCoverage(samples, 0, 151), { complete: false, samples: 4, maximum_gap_ms: 56 });
  assert.equal(sampleCoverage(samples.slice().reverse(), 0, 145).complete, false);
});

test('incomplete badge evidence blocks only the badge verdict', async () => {
  const { liveDecision } = await import('./decide.mjs');
  const observed = promised();
  observed.badge.splice(11, 1);
  const normal = liveDecision(observed);
  assert.equal(normal.status, 'inconclusive');
  assert.match(normal.deviation.row, /^F-26/);
  assert.equal(normal.deviation.actual.maximum_gap_ms, 100);
  assert.ok(normal.checks.some(check => check.id.startsWith('AC-4 C-1') && check.holds));
  const flipped = liveDecision(observed, FLIPPED);
  assert.equal(flipped.status, 'failed');
  assert.match(flipped.deviation.row, /^AC-4 B-1/);
  assert.equal(flipped.sampling.complete, false);
});

// Acceptance round 2, S-11, on the recorded v13.4.0 run: the last refresh answered 500 in the browser and the Engine log.
test('the recorded run fails at H-1 when its last refresh answered 500', () => {
  const { observed } = JSON.parse(readFileSync(new URL('./fixtures/observed-v13.4.0.json', import.meta.url)));
  observed.fetch_statuses[observed.fetch_statuses.length - 1] = 500;
  observed.engine_log_statuses[observed.engine_log_statuses.length - 1] = 500;
  const verdict = decide(observed);
  assert.equal(verdict.status, 'failed');
  assert.match(verdict.deviation.row, /^AC-4 H-1 /);
});
