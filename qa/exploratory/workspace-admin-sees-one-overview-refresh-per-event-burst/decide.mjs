// Pure verdict of the journey workspace-admin-sees-one-overview-refresh-per-event-burst (QA-12 AC-4,
// features/QA-12-1331-attention-overview/spec.md, design.md next to it). The doc promise is the
// release note release-notes.generated.ts#L2611 at the pinned commit (“refreshes the overview once per
// burst instead of several times a second”); the numbers come from invalidation-batcher.ts#L4-L5
// (INVALIDATION_QUIET_MS = 450, INVALIDATION_MAX_WAIT_MS = 2_000). Times are epoch milliseconds of
// the one machine that runs the Engine, the browser and the journey.

export const QUIET_MS = 450;
export const MAX_WAIT_MS = 2000;
const STREAM_MS = 5000;
const SAMPLE_MS = 50;

export const collectedCount = items => items.filter(item => item.reason === 'intake_collected')
  .reduce((sum, item) => sum + Math.max(1, item.counts?.intake ?? 1), 0);

export const EXPECTATION = { burst_fetches: 1 };
// The main expectation flipped (mutation check): the overview refreshes several times per burst.
export const FLIPPED = { burst_fetches: 3 };

const within = (t, phase) => t >= phase.start && t < phase.end;

// Values the sampled badge showed again after it had already moved on to another value.
export function revisits(values) {
  const runs = values.filter(v => v !== null).filter((v, i, all) => i === 0 || all[i - 1] !== v);
  const seen = new Set();
  const back = [];
  for (const [i, v] of runs.entries()) {
    if (seen.has(v) && i > 0) back.push(v);
    seen.add(v);
  }
  return back;
}

// Boundary gaps count too, including a delayed first or missing last sample.
export function sampleCoverage(samples, start, end) {
  const times = [start, ...samples.map(sample => sample.t), end];
  const gaps = times.slice(1).map((t, i) => t - times[i]);
  const maximum_gap_ms = Math.max(...gaps);
  return { complete: samples.length >= 2 && maximum_gap_ms <= SAMPLE_MS && gaps.every(gap => gap >= 0),
    samples: samples.length, maximum_gap_ms };
}

// observed: { phases: {burst: {start, end}, stream: {start, end}}, events: [{t, event}], fetches: [t],
//   fetch_statuses: [status per fetch], badge: [{t, v}], final: {badge, list}, readback: {count, names},
//   engine_log_fetches, engine_log_statuses: [status per logged request] }
export function rows(observed, expectation = EXPECTATION) {
  const { phases } = observed;
  const delivered = observed.events.filter(e => within(e.t, phases.burst) && e.event === 'connector.updated');
  const deliveredIds = new Set(delivered.map(e => e.id).filter(Boolean));
  const burstEvents = delivered.map(e => e.t).sort((a, b) => a - b);
  const streamEvents = observed.events.filter(e => within(e.t, phases.stream)).map(e => e.t).sort((a, b) => a - b);
  const burstFetches = observed.fetches.filter(t => within(t, phases.burst));
  const streamFetches = observed.fetches.filter(t => within(t, phases.stream)).sort((a, b) => a - b);
  const lastBurst = burstEvents.at(-1) ?? null;
  const span = burstEvents.length ? lastBurst - burstEvents[0] : null;
  // While the stream runs, the 2 s maximum wait bounds the refreshes; once it went quiet, one trailing
  // refresh follows after the quiet time, as after a burst (B-2).
  const lastStream = Math.max(...streamEvents);
  const during = streamFetches.filter(t => t < lastStream + QUIET_MS);
  const trailing = streamFetches.filter(t => t >= lastStream + QUIET_MS);
  const gaps = during.slice(1).map((t, i) => t - during[i]);
  const duration = lastStream - streamEvents[0];
  const eventGaps = streamEvents.slice(1).map((t, i) => t - streamEvents[i]);
  const samples = observed.badge.filter(s => s.t >= phases.burst.start && s.t <= phases.stream.end);
  const coverage = sampleCoverage(samples, phases.burst.start, phases.stream.end);
  const before = observed.before_count;
  const after = before;
  const values = [...samples.map(s => s.v), observed.final.badge];
  const burstSamples = samples.filter(s => within(s.t, phases.burst));
  const sorted = list => [...list].sort();
  return [
    ['AC-4 N-1 negative control: the stream carried a burst of at least 20 events within 1 s',
      { at_least_20: true, all_delivered: true, within_1s: true },
      { at_least_20: burstEvents.length >= 20, all_delivered: deliveredIds.size === observed.burst_sent && delivered.length === observed.burst_sent,
        within_1s: span !== null && span <= 1000 }],
    ['AC-4 B-1 GET /v1/attention requests of the Cockpit for the burst', expectation.burst_fetches, burstFetches.length],
    [`AC-4 B-2 the burst's fetch is issued after the burst went quiet (≥ ${QUIET_MS} ms after its last event)`, true,
      burstFetches.length === 1 && lastBurst !== null && burstFetches[0] - lastBurst >= QUIET_MS],
    [`AC-4 C-1 continuous stream (${streamEvents.length} events): at most one fetch per ${MAX_WAIT_MS} ms window while it runs, at most one after it went quiet`,
      { stream_of_20: true, five_seconds: true, continuous: true, during: true, trailing: true },
      { stream_of_20: streamEvents.length >= 20, five_seconds: duration >= STREAM_MS,
        continuous: eventGaps.every(gap => gap < QUIET_MS), during: gaps.every(gap => gap >= MAX_WAIT_MS), trailing: trailing.length <= 1 }],
    ['AC-4 F-1 the badge, sampled every 50 ms, never shows an older value again', { coverage: true, initial: true, collected_count_at_end_of_burst: true, valid_counts: true, stale: [] },
      { coverage: coverage.complete,
        initial: Number.isInteger(before) && before >= 0 && samples[0]?.v === before,
        collected_count_at_end_of_burst: burstSamples.at(-1)?.v === after,
        valid_counts: values.every(v => v === before || v === after), stale: revisits(values) }],
    ['AC-4 R-1 final collected-item badge and complete list equal the reader readbacks of GET /v1/attention and GET /v1/intake/items',
      { badge: Array.isArray(observed.readback.items) ? collectedCount(observed.readback.items) : null, list: sorted(observed.readback.names) }, { badge: observed.final.badge, list: sorted(observed.final.list) }],
    ["AC-4 L-1 the Engine access log counts the Cockpit session's /v1/attention requests", observed.fetches.length, observed.engine_log_fetches],
    // A refresh only counts as one when it succeeded: every counted request answered 200 in the
    // browser and in the Engine access log (a 500 would leave the overview stale).
    ['AC-4 H-1 every counted GET /v1/attention answered 200, in the browser and in the Engine log',
      { browser: observed.fetches.map(() => 200), engine: observed.fetches.map(() => 200) },
      { browser: observed.fetch_statuses ?? null, engine: observed.engine_log_statuses ?? null }],
  ];
}

const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

export function decide(observed, expectation = EXPECTATION) {
  const checks = [];
  for (const [id, expected, actual] of rows(observed, expectation)) {
    const holds = same(expected, actual);
    checks.push({ id, expected, actual, holds });
    if (!holds) return { status: 'failed', checks, deviation: { row: id, expected, actual } };
  }
  return { status: 'passed', checks, deviation: null };
}

// Missing samples make the badge observation inconclusive. An earlier network
// deviation already stands on the completed frame and request measurements.
export function liveDecision(observed, expectation = EXPECTATION) {
  const sampling = sampleCoverage(observed.badge, observed.phases.burst.start, observed.phases.stream.end);
  const verdict = decide(observed, expectation);
  if (sampling.complete || !verdict.deviation?.row.startsWith('AC-4 F-1')) {
    return { ...verdict, sampling };
  }
  const row = 'F-26 badge sampling covers both phases with a maximum gap of 50 ms';
  const expected = { complete: true };
  const checks = [...verdict.checks.slice(0, -1), { id: row, expected, actual: sampling, holds: false }];
  return { status: 'inconclusive', checks, deviation: { row, expected, actual: sampling }, sampling };
}
