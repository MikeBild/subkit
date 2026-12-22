// QA-14489: the pure verdicts of the three cockpit journeys. journey.mjs collects the observations
// (Cockpit, HTTP and the signed CLI); these functions only judge them.
export const ids = [
  'approval-owner-invite-and-activate-new-delegate',
  'auditor-reopen-filtered-event-across-timezones',
  'branding-discard-unpublished-unicode-preview',
];

export const expected = [
  'An unused invitation keeps the same pending decision with the administrator. Joining as Member makes that person eligible and routes the original item without resaving the preference.',
  'The time window, the decision filter and the selected event are preserved. The local display changes without changing the UTC boundaries.',
  'The Unicode subtitle is rendered in the local preview and abandoning it leaves the saved revision and subtitle unchanged.',
];

/** The unpublished subtitle of journey 3: accented Latin, Japanese, Greek and a symbol. */
export const unicodeDraft = 'Café crème · 東京 · Σίγμα ✓';

const verdict = (index, faults, actual) => ({
  status: faults.length ? 'failed' : 'passed',
  expected: expected[index],
  actual: faults.length ? faults.join('; ') : actual,
});
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const text = value => JSON.stringify(value ?? null);

/** Journey 1. `baseline` is the administrator's pending decision before the invitation; `before` what HTTP
 *  showed while the invitation was unused (`settings`: the administrator's setup approver, `attention`: the
 *  same decision); `member` the person the signed CLI joined (whoami with the key it saved); `after` the
 *  read-back once the administrator reopened Setup, `delegateView` the decision in the member's own list;
 *  `reopened` what a fresh browser got for the consumed link; `finalWaitingOn` the routing after that. */
export function judgeInvitation(o) {
  const faults = [];
  if (o.saveHttp !== 200) faults.push('saving the teammate in Setup answered HTTP ' + o.saveHttp);
  if (!o.invitation?.sameOrigin || o.invitation.path !== '/cockpit/invite')
    faults.push('the Cockpit prepared no invitation link on this Engine (' + text(o.invitation) + ')');
  if (!['cli', 'open'].includes(o.invitedView)) faults.push('the unused invitation link showed the ' + o.invitedView + ' view');
  if (!o.baseline) faults.push('the administrator had no pending decision before the invitation');
  if (!o.before.attention || o.before.attention.id !== o.baseline?.id)
    faults.push('while the invitation was unused the administrator saw ' + text(o.before.attention) + ' instead of the same pending decision');
  else if (o.before.attention.waiting_on !== null)
    faults.push('while the invitation was unused the decision waited on ' + text(o.before.attention.waiting_on));
  if (o.before.settings?.invitation_state !== 'pending' || o.before.settings?.can_approve === true)
    faults.push('while the invitation was unused the setup showed invitation ' + o.before.settings?.invitation_state + ' can_approve=' + o.before.settings?.can_approve);
  if (o.member?.role !== 'member' || o.member?.sameTenant !== true)
    faults.push('the CLI join produced role ' + o.member?.role + (o.member?.sameTenant ? '' : ' outside the workspace'));
  if (o.after.settings?.updated_at !== o.before.settings?.updated_at) faults.push('the preference was saved again');
  if (o.after.settings?.user_id !== o.member?.id || o.after.settings?.can_approve !== true || o.after.settings?.invitation_state !== 'member')
    faults.push('after the join the setup names ' + o.after.settings?.user_id + ' can_approve=' + o.after.settings?.can_approve + ' invitation ' + o.after.settings?.invitation_state);
  if (!o.after.attention || o.after.attention.id !== o.baseline?.id) faults.push('after the join the administrator no longer sees the same decision');
  else if (o.after.attention.waiting_on?.user_id !== o.member?.id) faults.push('after the join the decision waits on ' + text(o.after.attention.waiting_on));
  if (o.after.delegateView?.id !== o.baseline?.id) faults.push('the new member does not see the same decision');
  if (o.reopened?.view !== 'gone' || o.reopened?.code !== 'invite_already_redeemed')
    faults.push('reopening the consumed link showed the ' + o.reopened?.view + ' view with HTTP ' + o.reopened?.http + ' ' + (o.reopened?.code ?? ''));
  if (o.finalWaitingOn !== o.member?.id) faults.push('after the consumed link the decision waits on ' + o.finalWaitingOn);
  return verdict(0, faults, 'The unused invitation left the same decision with the administrator (waiting_on null, pending); after the CLI join the Member could approve, '
    + 'the same item waited on them, the setup timestamp was unchanged and the consumed link was refused as already redeemed.');
}

/** The local text the Cockpit's date fields show for an instant in a time zone (en-US, 24 h). */
export function localDisplay(instant, timeZone) {
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone,
  }).format(new Date(instant));
}

const seen = (read, action) => read?.watched?.[action]?.response === true && read.watched[action].visible === true;
const absent = (read, action) => read?.watched?.[action]?.response === false && read.watched[action].visible === false;

/** Journey 2. Every round holds the seeded events (`control`, `targets`, `entry`: the opened event), the minute
 *  range (`range`, `outsideRange` in UTC ISO), the HTTP list and detail read-back (`individual`) and the reads:
 *  `all` (no scope), `before` (Decisions applied), `same` and `across` (the normal link in fresh sessions in the
 *  origin and the other zone), `explicit` (the event link) and `outside` (a later range). A read records the
 *  zone, the Cockpit request (`from`, `to`, `actions`), the event IDs it answered, the page state (`scope`,
 *  `fromDisplay`, `toDisplay`, `filterAddress`, `selectedEntry`) and `watched`: per seeded action, whether the
 *  response held it and the timeline showed it. `detail` is the event the explicit link loaded. */
export function judgeAuditLink(o) {
  const faults = [];
  if (!o.rounds?.length) faults.push('no round completed');
  for (const r of o.rounds ?? []) {
    const name = r.origin + ' to ' + r.receiver + ': ';
    const add = message => faults.push(name + message);
    if (!r.individual) add('the seeded events could not be read back individually over HTTP');
    for (const action of [r.control, ...r.targets]) if (!seen(r.all, action)) add('the unfiltered range does not show ' + action);
    for (const [label, read] of [['before', r.before], ['same zone', r.same], ['other zone', r.across]]) {
      if (!read) { add('the ' + label + ' read is missing'); continue; }
      for (const action of r.targets) if (!seen(read, action)) add(label + ': Decisions does not show ' + action);
      if (!absent(read, r.control)) add(label + ': Decisions shows the control ' + r.control);
      if (read.scope !== 'decisions') add(label + ': the scope is ' + read.scope);
      if (read.from !== r.range.from || read.to !== r.range.to)
        add(label + ': the request used ' + read.from + ' to ' + read.to + ' instead of ' + r.range.from + ' to ' + r.range.to);
      if (read.fromDisplay !== localDisplay(r.range.from, read.zone) || read.toDisplay !== localDisplay(r.range.to, read.zone))
        add(label + ': ' + read.zone + ' shows ' + read.fromDisplay + ' to ' + read.toDisplay + ', expected ' + localDisplay(r.range.from, read.zone) + ' to ' + localDisplay(r.range.to, read.zone));
    }
    if (r.before && r.across && r.before.fromDisplay === r.across.fromDisplay) add('the local display did not change between ' + r.origin + ' and ' + r.receiver);
    for (const [label, read] of [['same zone', r.same], ['other zone', r.across], ['event link', r.explicit]]) {
      if (!read || !r.before) continue;
      if (!same(read.eventIds, r.before.eventIds)) add(label + ': the events changed to ' + read.eventIds.length + ' from ' + r.before.eventIds.length);
      if (read.filterAddress !== r.before.filterAddress) add(label + ': the filter address changed to ' + read.filterAddress);
    }
    for (const [label, read] of [['same zone', r.same], ['other zone', r.across]])
      if (read && r.before && !same(read.actions, r.before.actions)) add(label + ': the requested decision actions changed');
    if (!r.before?.actions?.length) add('the Decisions request named no actions');
    if (r.explicit?.selectedEntry !== r.entry.id || r.detail?.id !== r.entry.id || r.detail?.action !== r.entry.action)
      add('the event link opened ' + text(r.detail?.id ?? r.explicit?.selectedEntry) + ' instead of ' + r.entry.action);
    else if (r.targets.some(action => !seen(r.explicit, action))) add('the event link lost the filtered events');
    if (r.outside?.from !== r.outsideRange.from || r.outside?.to !== r.outsideRange.to || r.targets.some(action => !absent(r.outside, action)))
      add('the later range did not exclude the target events');
  }
  const first = o.rounds?.[0];
  return verdict(1, faults, (o.rounds ?? []).length + ' rounds kept ' + (first?.before?.actions?.length ?? 0) + ' requested decision actions, the same '
    + (first?.targets?.length ?? 0) + ' target events and the selected event; ' + (first ? first.across.zone + ' showed ' + first.across.fromDisplay + ' for ' + first.range.from : '')
    + '; the later range excluded them.');
}

/** Journey 3. `baseline`, `during` and `after` are the saved branding (revision, subtitle) a second
 *  administrator read over HTTP before, during the draft and after the reload; `previewText` the local
 *  preview's text; `reopened` the subtitle field after the reload; `browserWrites` the branding writes
 *  the Cockpit sent. */
export function judgeBrandingDiscard(o) {
  const faults = [];
  if (!String(o.previewText ?? '').includes(o.draft)) faults.push('the local preview did not render the Unicode subtitle');
  if (!same(o.during, o.baseline)) faults.push('during the draft the saved branding was ' + text(o.during) + ' instead of ' + text(o.baseline));
  if (o.reopened !== (o.baseline?.subtitle ?? '')) faults.push('the reloaded editor shows ' + text(o.reopened));
  if (!same(o.after, o.baseline)) faults.push('after abandoning the draft the saved branding is ' + text(o.after) + ' instead of ' + text(o.baseline));
  if (o.browserWrites?.length) faults.push('the Cockpit sent ' + o.browserWrites.map(row => row.method + ' HTTP ' + row.status).join(', ') + ' to the branding');
  return verdict(2, faults, 'The preview showed the Unicode subtitle; revision ' + o.baseline?.revision + ' and subtitle ' + text(o.baseline?.subtitle)
    + ' stayed the same during the draft and after the reload, and the reloaded editor showed the saved subtitle.');
}
