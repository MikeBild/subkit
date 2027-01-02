// QA-14525: the four journeys, their criteria and one pure verdict per journey over what journey.mjs observed.
export const ids = [
  'chat-member-finds-task-run-only-via-task',
  'chat-member-renew-personal-rule-and-verify-expiry',
  'cli-clipper-install-update-preserves-and-selects-profile-destination',
  'cli-refuse-restore-of-current-file-version',
];
export const expected = [
  "The owner's normal Cockpit chat list includes the ordinary control conversation and excludes the task run conversation. The Runs tab still opens that exact task run conversation.",
  'The manual renewal sets the lifetime of the same rule to 90 days from now.',
  'The existing installation keeps its address. A new installation uses the active profile or the explicit destination, without changing other installations.',
  'The current file version returns HTTP 409 current_version without changing history; restoring an earlier version succeeds and appends a version with its original bytes.',
];

const DAY = 24 * 60 * 60 * 1000;
/** The minute a date on a Cockpit page names, for example "Validity: until Apr 2, 2027, 1:35 PM" in UTC. */
export const shownMinute = text => Math.floor(Date.parse(String(text).replace(/^.*\buntil /, '') + ' UTC') / 60000);
const show = value => JSON.stringify(value) ?? 'nothing';
const same = (a, b) => show(a) === show(b);
/** The verdict: passed without a fault, otherwise failed with every fault the journey observed. */
function verdict(index, o, faults) {
  const found = faults.filter(Boolean);
  return { status: found.length ? 'failed' : 'passed', expected: expected[index], ...(found.length ? { actual: found.join('; ') } : {}), observation: o };
}

/** Journey 1: the list before and after the run conversation was opened through Tasks › Runs. */
export function judgeTaskRunChat(o) {
  const list = (rows, when) => [
    !rows.includes(o.control.title) && when + ' the chat list misses the ordinary conversation: ' + show(rows),
    rows.some(title => title !== o.control.title) && when + ' the chat list shows more than the ordinary conversation: ' + show(rows),
    rows.filter(title => title === o.control.title).length > 1 && when + ' the chat list shows the ordinary conversation more than once: ' + show(rows),
  ];
  return verdict(0, o, [
    !(o.run.conversation && o.run.conversation !== o.control.id) && 'the run has no conversation of its own: ' + show(o.run),
    o.run.listed !== o.run.conversation && 'the second key read conversation ' + show(o.run.listed) + ' on the run instead of ' + show(o.run.conversation),
    o.run.readable !== 200 && "the second key's read of the run conversation answered HTTP " + o.run.readable,
    ...list(o.listBefore, 'before opening the run'),
    o.opened.path !== '/cockpit/chat/' + o.run.conversation && 'the Runs tab opened ' + show(o.opened.path) + ' instead of the run conversation ' + show(o.run.conversation),
    o.opened.http !== 200 && 'the Cockpit read the opened conversation with HTTP ' + o.opened.http,
    o.opened.task !== o.task.name && 'the opened conversation names the task ' + show(o.opened.task) + ' instead of ' + show(o.task.name),
    ...list(o.listAfter, 'after opening the run'),
  ]);
}

/** Journey 2: `clickedAt` and `answeredAt` enclose the renewal on the clock of this machine, which the Engine shares. */
export function judgeRenewal(o) {
  const expiry = Date.parse(o.after?.expires_at ?? '');
  const entry = o.audit[0];
  return verdict(1, o, [
    o.before.state !== 'active' && 'before the renewal the rule was ' + show(o.before.state),
    o.http !== 200 && 'the renewal answered HTTP ' + o.http,
    o.renewedId !== o.before.id && 'the Cockpit renewed rule ' + show(o.renewedId) + ' instead of ' + show(o.before.id),
    !o.after && 'after the renewal the second key no longer saw the rule',
    o.after && o.after.state !== 'active' && 'after the renewal the rule was ' + show(o.after.state),
    o.after && !(expiry >= o.clickedAt + 90 * DAY && expiry <= o.answeredAt + 90 * DAY) &&
      'the rule expires ' + show(o.after.expires_at) + ', not 90 days after the renewal between ' + new Date(o.clickedAt).toISOString() + ' and ' + new Date(o.answeredAt).toISOString(),
    o.after && !(expiry > Date.parse(o.before.expires_at)) && 'the renewal did not move the expiry ' + show(o.before.expires_at),
    o.after && !same({ ...o.after, expires_at: null }, { ...o.before, expires_at: null }) && 'the renewal changed more than the expiry: ' + show(o.before) + ' became ' + show(o.after),
    !same(o.rulesAfter, [o.before.id]) && 'after the renewal the member has the rules ' + show(o.rulesAfter) + ' instead of only ' + show(o.before.id),
    o.after && shownMinute(o.reloaded) !== Math.floor(expiry / 60000) && 'after the reload Settings › Rules shows ' + show(o.reloaded) + ' instead of ' + show(o.after.expires_at),
    o.audit.length !== 1 && 'the audit trail holds ' + o.audit.length + ' renewals of the rule instead of 1',
    entry && entry.actor_id !== o.member && 'the audit trail names ' + show(entry.actor_id) + ' instead of the member ' + show(o.member),
    !same(o.notesAfter, o.notesBefore) && 'the renewal wrote to the notes service: ' + show(o.notesAfter),
  ]);
}

/** Journey 3: an installation as read from disk, compared with the release archive. */
export function judgeClipper(o) {
  const install = (seen, address, when) => [
    seen.config === null && when + ' has no install configuration',
    seen.config !== null && !same(seen.config, { engine_url: address }) && when + ' is configured with ' + show(seen.config) + ' instead of ' + show(address),
    seen.differing.length > 0 && when + ' differs from the release archive in ' + show(seen.differing),
  ];
  const { primary, secondary } = o.addresses;
  return verdict(2, o, [
    o.archive.http !== 200 && 'the Engine answered its Clipper archive with HTTP ' + o.archive.http,
    o.archive.sha256 !== o.archive.released && 'the Engine serves a Clipper archive that differs from the release',
    ...install(o.first, primary, 'the first installation'),
    !same(o.stale.differing, [o.staleFile]) && 'the installation was not stale before the update: ' + show(o.stale.differing),
    o.activeBeforeUpdate !== 'secondary' && 'before the update the active profile was ' + show(o.activeBeforeUpdate),
    ...install(o.updated, primary, 'the updated installation'),
    ...install(o.fresh, secondary, 'the new installation'),
    ...install(o.explicit, primary, 'the installation with an explicit address'),
    ...install(o.final.updated, primary, 'at the end the updated installation'),
    ...install(o.final.fresh, secondary, 'at the end the new installation'),
    o.activeAfter !== 'secondary' && 'at the end the active profile was ' + show(o.activeAfter),
    ...o.reached.flatMap(row => [
      row.http !== 200 && 'the configured address ' + row.address + ' answered HTTP ' + row.http,
      !row.cockpit && 'the configured address ' + row.address + ' did not open the Cockpit sign-in',
    ]),
  ]);
}

/** Journey 4: history and bytes as another member reads them, and the version rows of the Cockpit. */
export function judgeRestore(o) {
  const history = (rows, when, wanted) => !same(rows, wanted) && when + ' the reader saw the versions ' + show(rows) + ' instead of ' + show(wanted);
  const bytes = (seen, when, wanted) => !same(seen, { http: 200, sha256: wanted }) && when + ' the reader downloaded ' + show(seen) + ' instead of HTTP 200 with ' + show(wanted);
  const two = [{ version: 2, current: true }, { version: 1, current: false }];
  const three = [{ version: 3, current: true }, { version: 2, current: false }, { version: 1, current: false }];
  return verdict(3, o, [
    history(o.before.versions, 'before the restore', two),
    bytes(o.before.content, 'before the restore', o.sha256.replacement),
    o.refused.exit === 0 && 'the CLI restored the current version',
    !same([o.refused.http, o.refused.code], [409, 'current_version']) && 'restoring the current version answered HTTP ' + o.refused.http + ' ' + show(o.refused.code) + ' instead of 409 current_version',
    history(o.afterRefusal.versions, 'after the refusal', two),
    bytes(o.afterRefusal.content, 'after the refusal', o.sha256.replacement),
    o.restored.exit !== 0 && 'the CLI could not restore version 1: ' + show(o.restored.error),
    o.restored.exit === 0 && o.restored.id !== o.file && 'the restore answered file ' + show(o.restored.id) + ' instead of ' + show(o.file),
    history(o.afterRestore.versions, 'after restoring version 1', three),
    bytes(o.afterRestore.content, 'after restoring version 1', o.sha256.original),
    !same(o.cockpit, [3, 2, 1]) && 'the Cockpit lists the versions ' + show(o.cockpit) + ' instead of [3,2,1]',
  ]);
}
