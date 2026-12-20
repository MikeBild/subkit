// QA-14475: the pure verdicts of the three cockpit journeys. journey.mjs collects the observations
// (HTTP, MCP, CLI, Cockpit and the synthetic provider); these functions only judge them.
export const ids = [
  'agent-briefing-two-repositories-retain-independent-domain-scope',
  'anonymous-feedback-retry-after-lost-acceptance',
  'api-caller-sees-product-health-turn-false-when-authority-is-consumed',
];

export const expected = [
  'Before confirmation the draft stays invisible. After confirmation inventory finds the confirmed source and keeps it after the extension. Research stays separate.',
  'A repeated documented JSON POST with the same client_request_id returns the stored report. A new ID creates a separate entry.',
  'The product health endpoint is unhealthy without a live execution authority, healthy while approval is usable, unhealthy when its final run consumes it, and healthy again after a new approval.',
];

const verdict = (index, faults, actual) => ({
  status: faults.length ? 'failed' : 'passed',
  expected: expected[index],
  actual: faults.length ? faults.join('; ') : actual,
});
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sorted = list => [...list].sort();

/** Journey 1. `o` holds what each channel showed for the confirmed source (`slug`, `title`, `sourceId`):
 *  draft (before confirmation): briefings of both repositories and the MCP search;
 *  confirmed: the proposal status, both briefings, the MCP citation and the HTTP source;
 *  extended: both briefings after inventory was extended with supply. */
export function judgeBriefing(o) {
  const has = (value, needle) => Boolean(needle) && JSON.stringify(value ?? null).includes(needle);
  const sources = briefing => briefing?.knowledge_sources ?? [];
  const faults = [];
  if ([o.draft.inventory, o.draft.research, o.draft.search].some(seen => has(seen, o.title) || has(seen, o.slug)))
    faults.push('the unconfirmed draft was visible before confirmation');
  if (o.confirmed.status !== 'confirmed') faults.push('the proposal is ' + o.confirmed.status + ' after the Cockpit confirmation');
  if (!o.sourceId) faults.push('the HTTP read-back found no confirmed source');
  if (!sources(o.confirmed.inventory).includes(o.slug)) faults.push('the inventory briefing does not list the confirmed source');
  if (!has(o.confirmed.search, o.title) || !(has(o.confirmed.search, o.sourceId) || has(o.confirmed.search, o.slug)))
    faults.push('the MCP search does not cite the confirmed source');
  if (!same(o.extended.inventory?.domains, ['inventory', 'supply'])) faults.push('the extended domains are ' + JSON.stringify(o.extended.inventory?.domains));
  if (!sources(o.extended.inventory).includes(o.slug)) faults.push('the inventory briefing lost the confirmed source after the extension');
  if (!same(o.extended.research?.domains, ['research'])) faults.push('the research domains changed to ' + JSON.stringify(o.extended.research?.domains));
  if (sources(o.confirmed.research).includes(o.slug) || sources(o.extended.research).includes(o.slug))
    faults.push('the research briefing lists the inventory source');
  return verdict(0, faults, 'Draft invisible before confirmation; inventory cites ' + o.slug + ' before and after adding supply; research stays ' + JSON.stringify(o.extended.research?.domains) + ' without it.');
}

/** Journey 2. `first` is the acceptance the client discarded, `retry` the repeat with the same
 *  client_request_id, `distinct` the later report with a new ID; `inbox.*` are the feedback item IDs the
 *  operator read over HTTP, `stored.*` the stored item (body and attachment digest) before and after the retry. */
export function judgeFeedback(o) {
  const faults = [];
  const accepted = response => [200, 201].includes(response?.http);
  if (o.first.http !== 201 || o.first.replayed !== false) faults.push('the first POST answered ' + o.first.http + ' replayed=' + o.first.replayed);
  if (!same(o.inbox.afterFirst, [o.first.intake])) faults.push('after the lost acceptance the Inbox holds ' + JSON.stringify(o.inbox.afterFirst));
  if (!accepted(o.retry) || o.retry.id !== o.first.id || o.retry.intake !== o.first.intake)
    faults.push('the retry answered ' + o.retry.http + ' with report ' + o.retry.id + ' instead of the stored ' + o.first.id);
  if (o.retry.replayed !== true) faults.push('the retry is not marked replayed');
  if (!same(o.inbox.afterRetry, [o.first.intake])) faults.push('after the retry the Inbox holds ' + JSON.stringify(o.inbox.afterRetry));
  if (!same(o.stored.beforeRetry, o.stored.afterRetry)) faults.push('the stored report changed with the retry');
  if (o.distinct.http !== 201 || o.distinct.replayed !== false || !o.distinct.intake || o.distinct.intake === o.first.intake)
    faults.push('the report with a new ID answered ' + o.distinct.http + ' replayed=' + o.distinct.replayed + ' intake=' + o.distinct.intake);
  if (!same(sorted(o.inbox.final), sorted([o.first.intake, o.distinct.intake].filter(Boolean))) || new Set(o.inbox.final).size !== 2)
    faults.push('the Inbox finally holds ' + JSON.stringify(o.inbox.final));
  return verdict(1, faults, 'Retry replayed report ' + o.first.id + ' unchanged; the new ID created a second Inbox entry.');
}

/** Journey 3. Each health reading is `{status, ok}` from GET /v1/health with a product caller's bearer;
 *  `provider` counts the requests the independent synthetic provider received. */
export function judgeHealth(o) {
  const faults = [];
  const reading = (name, ok) => {
    const value = o[name];
    if (value?.status !== 200 || value?.ok !== ok) faults.push(name + ' health was HTTP ' + value?.status + ' ok=' + value?.ok + ', expected ok=' + ok);
  };
  reading('before', false);
  reading('armed', true);
  if (o.first.admission !== 202 || !o.first.completed) faults.push('the approved run answered ' + o.first.admission + (o.first.completed ? '' : ' and did not complete'));
  reading('depleted', false);
  reading('independent', false);
  if (o.provider.atDepletion !== 1) faults.push('the provider received ' + o.provider.atDepletion + ' requests for one run');
  reading('reopened', true);
  if (o.second.admission !== 202 || !o.second.completed || o.second.id === o.first.id)
    faults.push('the run after the new approval answered ' + o.second.admission + (o.second.completed ? '' : ' and did not complete'));
  reading('final', false);
  if (o.provider.total !== 2) faults.push('the provider received ' + o.provider.total + ' requests for two runs');
  return verdict(2, faults, 'Health false before approval, true while approved, false for both callers after the run, true after a new approval, false after its run; the provider saw 2 requests.');
}
