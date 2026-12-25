// Pure verdict of the journey workspace-admin-snoozes-and-restores-an-entry-in-step (QA-12 AC-5,
// features/QA-12-1331-attention-overview/spec.md, design.md next to it). Expected result, fixed
// before the run: apps/engine/src/http/reference/find-your-way-in-the-cockpit.en.md#L86-L97 at the
// pinned commit (“The entry moves to the collapsed **Snoozed** section”, “select **Show again**”,
// “hides an entry for at most 30 days”, “`GET /v1/attention` lists snoozed entries under `snoozed`”,
// “The audit log records “Entry snoozed” and “Snooze ended””) and the release note
// release-notes.generated.ts#L2613 (badge and list in step). N, the number of entries before the
// first snooze, is read from the run; every later step is fixed relative to it.

// Each step: which entry ('a', 'b' or null) is hidden afterwards.
export const STEPS = [
  ['before', 'S-1 before: badge, “Needs you” and get_attention agree', null, 'a'],
  ['api_snooze', 'S-2 after POST /v1/attention/snooze of A: A moves to Snoozed', 'a', 'a'],
  ['cockpit_restore', 'S-3 after “Show again” on A in the Cockpit: A is back', null, 'a'],
  ['cockpit_snooze', 'S-4 after the Cockpit “Snooze” action on B: B moves to Snoozed', 'b', 'b'],
  ['api_unsnooze', 'S-5 after POST /v1/attention/unsnooze of B: B is back', null, 'b'],
  ['too_long', 'S-6 after the refused 31-day snooze of A: nothing changed', null, 'a'],
];

export const EXPECTATION = { hides: true, too_long: { status: 422, code: 'snooze_too_long', message: 'A snooze lasts at most 30 days.' } };

// The main expectation flipped (mutation check): a snooze is expected to leave the entry listed.
export const FLIPPED = { ...EXPECTATION, hides: false };

const sorted = names => Array.isArray(names) ? [...names].sort() : null;

// What one reading shows: counts of the three channels, where the target entry is, and the full
// entries of the Cockpit's "Needs you" and Snoozed sections and of MCP get_attention's items and
// snoozed, so matching counts cannot hide a different entry in one channel.
// state: { badge, list: [names under Needs you], snoozed_section: [names], mcp: { items: [names], snoozed: [names] } }
export function view(state, target) {
  if (!state) return null;
  return { badge: state.badge, list: state.list.length, mcp: state.mcp.items.length,
    in_list: state.list.includes(target), in_snoozed: state.snoozed_section.includes(target),
    mcp_listed: state.mcp.items.includes(target), mcp_snoozed: state.mcp.snoozed.includes(target),
    list_entries: sorted(state.list), snoozed_entries: sorted(state.snoozed_section),
    mcp_items: sorted(state.mcp.items), mcp_snoozed_entries: sorted(state.mcp.snoozed) };
}

// base: the names under "Needs you" before the first snooze. A hidden target leaves exactly the other
// entries listed and only the target snoozed, in the Cockpit and in MCP alike.
function promisedView(base, target, hidden) {
  const n = base?.length ?? null;
  const count = hidden ? n - 1 : n;
  const listed = base ? sorted(base.filter(name => !hidden || name !== target)) : null;
  const snoozed = hidden ? [target] : [];
  return { badge: count, list: count, mcp: count, in_list: !hidden, in_snoozed: hidden, mcp_listed: !hidden, mcp_snoozed: hidden,
    list_entries: listed, snoozed_entries: snoozed, mcp_items: listed, mcp_snoozed_entries: snoozed };
}

export function rows(observed, expectation = EXPECTATION) {
  const base = Array.isArray(observed.steps.before?.list) ? observed.steps.before.list : null;
  const out = [];
  for (const [step, label, hides, target] of STEPS) {
    const hidden = hides !== null && expectation.hides;
    const name = observed.names[target];
    if (observed.surface === 'inbox') {
      const expected = promisedView(Object.values(observed.names), name, hidden);
      const active = observed.steps.before.mcp.items.filter(item => !hidden || item !== name);
      // Since #1703 (5f89c49ac, owner decision of 2026-12-24, supersedes #1353) the rail count
      // nav-intake-count shows every active Inbox row, so it equals the active get_attention items.
      Object.assign(expected, { badge: active.length, mcp: active.length, mcp_items: sorted(active),
        in_snoozed: false, snoozed_entries: [] });
      const key = step === 'cockpit_restore' ? 'api_restore_a' : step;
      out.push([`AC-5 ${key}: Inbox and MCP placement`, expected, view(observed.steps[key], name)]);
    } else {
      out.push([`AC-5 ${label}`, promisedView(base, name, hidden), view(observed.steps[step], name)]);
    }
    if (step === 'too_long') {
      out.splice(out.length - 1, 0, ['AC-5 N-1 a snooze of 31 days is refused (“at most 30 days”)', expectation.too_long, observed.too_long]);
    }
  }
  out.push(['AC-5 S-6 badge, Needs you, Snoozed and MCP are unchanged by refusal', observed.steps.api_unsnooze, observed.steps.too_long]);
  // The public audit API omits the attention key. Its trace ID joins the audit event
  // to the API or Cockpit request that supplied the key for that specific entry.
  const requests = observed.actions ?? [];
  const audit = Array.isArray(observed.audit) ? observed.audit : [];
  const wanted = [['snoozed', 'a'], ['unsnoozed', 'a'], ['snoozed', 'b'], ['unsnoozed', 'b']];
  const matched = wanted.map(([action, entry], index) => {
    const request = requests[index];
    const key = observed.keys?.[entry];
    return Boolean(key && request?.trace_id && request.attention_key === key)
      && audit.some(event => event.trace_id === request.trace_id && event.result === 'success'
        && event.action === 'attention.' + action);
  });
  out.push(['AC-5 A-1 audit log confirms the exact successful action on each entry',
    { records: 4, distinct_requests: 4, matched: [true, true, true, true] },
    { records: audit.length, distinct_requests: new Set(requests.map(r => r.trace_id)).size, matched }]);
  return out;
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
