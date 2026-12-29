// QA-14510: the pure verdicts of the four chat composer journeys. journey.mjs collects the observations
// (Cockpit in Chromium sessions and HTTP with a second credential); these functions only judge them.
// Expected behaviour: the catalog criteria and apps/engine/src/http/reference/reference-files-results-signals.en.md,
// "Files for your next chat message": the Cockpit chat picks waiting files up when it opens or gets focus;
// files are limited to 5 MB; only you see, take or remove your own waiting files, someone else's id answers
// 404; if one of the claimed ids is not waiting, the whole claim is refused with 404 and nothing changes.
import { createHash } from 'node:crypto';

export const ids = [
  'chat-composer-discover-staged-file-on-focus',
  'chat-composer-keeps-private-handoff-with-its-owner',
  'chat-composer-reject-stale-selection-atomically',
  'chat-composer-rejects-oversized-attachment-without-creating-file',
];

export const expected = [
  'The composer offers the new entry and the file stays readable independently.',
  'The other member sees no pending item and both mutations are refused. The owner still claims the exact file.',
  'The first claim has no partial effect; the corrected selection attaches exactly one file.',
  'The oversized attachment returns HTTP 413 and changes neither the tray nor stored file IDs. The exact-limit attachment is accepted with identical content.',
];

/** The composer's file limit: "5 MB" in the reference, 5 MiB in bytes. */
export const composerLimitBytes = 5 * 1024 * 1024;

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
/** A tray chip reads "<filename> · <size>"; the filename is the part before the first separator. */
export const chipFilenames = labels => (labels ?? []).map(label => String(label).split(' · ')[0].trim());

const verdict = (index, faults, actual) => ({
  status: faults.length ? 'failed' : 'passed',
  expected: expected[index],
  actual: faults.length ? faults.join('; ') : actual,
});
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const text = value => JSON.stringify(value ?? null);
const sorted = values => [...(values ?? [])].sort();
const answered = reply => 'HTTP ' + reply?.http + (reply?.code ? ' ' + reply.code : '');
/** A download that answered 200 with exactly the expected bytes. */
const identical = (download, digest) => download?.http === 200 && download.sha256 === digest;

/** Journey 1. `chipsBefore` / `focusBefore`: the open chat tab's chips and `document.hasFocus()` while
 *  another tab has the focus; `staged` the HTTP stage ({http, id, file, filename}); `refresh` the Cockpit's
 *  own composer read after the chat tab got the focus back ({http} or null); `focusAfter`, `chipsAfter`
 *  the same tab afterwards; `pending` the pending ids the member's reader key lists; `download` the
 *  reader's download of the staged file ({http, sha256}); `expectedSha256` the digest of the staged bytes. */
export function judgeFocus(o) {
  const faults = [];
  if (o.focusBefore !== false) faults.push('the chat tab kept the focus while another tab was in front, so the refocus could not be observed');
  if ((o.chipsBefore ?? []).length) faults.push('the open composer already showed ' + text(chipFilenames(o.chipsBefore)) + ' before the file was staged');
  if (o.staged?.http !== 201) faults.push('staging the file for the open chat answered ' + answered(o.staged));
  if (o.focusAfter !== true) faults.push('the chat tab did not get the focus back');
  if (!o.refresh) faults.push('the Cockpit did not read the composer again when the chat tab regained the focus');
  else if (o.refresh.http !== 200) faults.push('the Cockpit read the composer after the refocus with HTTP ' + o.refresh.http);
  if (!same(chipFilenames(o.chipsAfter), [o.staged?.filename])) faults.push('after the refocus the composer offers ' + text(chipFilenames(o.chipsAfter)) + ' instead of ' + text([o.staged?.filename]));
  if (!same(o.pending, [o.staged?.id])) faults.push('the independent HTTP read lists the pending ids ' + text(o.pending) + ' instead of exactly ' + text([o.staged?.id]));
  if (!identical(o.download, o.expectedSha256)) faults.push('the independent download of the staged file answered HTTP ' + o.download?.http + ' with sha256 ' + text(o.download?.sha256) + ' instead of ' + text(o.expectedSha256));
  return verdict(0, faults, 'With another tab in front, ' + text(o.staged?.filename) + ' was staged; when the chat tab regained the focus the Cockpit read the composer again (HTTP '
    + o.refresh?.http + ') and offered exactly that file. The reader key listed the one pending id and downloaded identical bytes.');
}

/** Journey 2. `staged` the owner's stage ({http, id, file, filename}); `other` member B's view and attempts
 *  ({cockpit: the Cockpit's own composer read {http, items: pending ids}, chips, pending: B's HTTP read,
 *  remove, claim: {http, code}, attachments: file ids on B's conversation}); `owner` the owner afterwards
 *  ({pendingAfterRefusals: reader key, chips: a fresh Cockpit session, claim, attachments,
 *  pendingAfterClaim, download}); `expectedSha256` the digest of the staged bytes. */
export function judgePrivateHandoff(o) {
  const faults = [];
  const other = o.other ?? {}, owner = o.owner ?? {};
  if (o.staged?.http !== 201) faults.push('the owner could not stage the handoff: ' + answered(o.staged));
  if (other.cockpit?.http !== 200) faults.push("the other member's Cockpit read the composer with HTTP " + other.cockpit?.http);
  else if ((other.cockpit.items ?? []).length) faults.push("the other member's Cockpit received the pending items " + text(other.cockpit.items));
  if ((other.chips ?? []).length) faults.push("the other member's Cockpit composer shows " + text(chipFilenames(other.chips)));
  if (!same(other.pending, [])) faults.push('the other member reads the pending items ' + text(other.pending) + ' over HTTP');
  if (other.remove?.http !== 404) faults.push("the other member's removal of the owner's entry answered " + answered(other.remove) + ' instead of 404');
  if (other.claim?.http !== 404) faults.push("the other member's claim of the owner's entry answered " + answered(other.claim) + ' instead of 404');
  if (!same(other.attachments, [])) faults.push("the other member's conversation holds " + text(other.attachments));
  if (!same(owner.pendingAfterRefusals, [o.staged?.id])) faults.push("after the other member's attempts the owner's composer lists " + text(owner.pendingAfterRefusals) + ' instead of ' + text([o.staged?.id]));
  if (!same(chipFilenames(owner.chips), [o.staged?.filename])) faults.push("the owner's fresh Cockpit session offers " + text(chipFilenames(owner.chips)) + ' instead of ' + text([o.staged?.filename]));
  if (owner.claim?.http !== 200) faults.push("the owner's claim answered " + answered(owner.claim));
  if (!same(owner.attachments, [o.staged?.file])) faults.push("the owner's conversation holds " + text(owner.attachments) + ' instead of exactly ' + text([o.staged?.file]));
  if (!same(owner.pendingAfterClaim, [])) faults.push("after the claim the owner's composer still lists " + text(owner.pendingAfterClaim));
  if (!identical(owner.download, o.expectedSha256)) faults.push('the claimed file downloaded with HTTP ' + owner.download?.http + ' and sha256 ' + text(owner.download?.sha256) + ' instead of ' + text(o.expectedSha256));
  return verdict(1, faults, "The other member's Cockpit and HTTP read showed no pending item; the removal and the claim of the owner's entry both answered 404 and the other conversation stayed empty. "
    + 'The owner still saw ' + text(o.staged?.filename) + ', claimed it and read identical bytes back.');
}

/** Journey 3. `stale` and `live` the two staged entries ({id, file, filename}); `removed` the removal of the
 *  stale entry ({http}); `trayBefore` / `linksBefore` the reader's pending ids and the conversation's file ids
 *  before the mixed claim; `rejected` its answer; `trayAfter` / `linksAfter` the same reads after it;
 *  `cockpitAfterRejection` a fresh Cockpit session on the conversation ({http: its own attachments read,
 *  attachments, chips}); `corrected` the claim of the live id alone ({http, files}); `correctedLinks` /
 *  `correctedPending` the reader's reads after it; `cockpitAfterCorrection` the reloaded Cockpit. */
export function judgeStaleSelection(o) {
  const faults = [];
  const live = o.live ?? {};
  if (o.removed?.http !== 204) faults.push('removing the stale entry answered ' + answered(o.removed));
  if (!same(o.trayBefore, [live.id])) faults.push('before the mixed claim the composer lists ' + text(o.trayBefore) + ' instead of only the live entry');
  if (!same(o.linksBefore, [])) faults.push('the new conversation already holds ' + text(o.linksBefore));
  if (o.rejected?.http !== 404) faults.push('the claim of a live and a removed id answered ' + answered(o.rejected) + ' instead of 404');
  if (!same(o.trayAfter, o.trayBefore)) faults.push('the refused claim changed the composer to ' + text(o.trayAfter));
  if (!same(o.linksAfter, [])) faults.push('the refused claim attached ' + text(o.linksAfter) + ' to the conversation');
  const first = o.cockpitAfterRejection ?? {};
  if (first.http !== 200) faults.push('the fresh Cockpit session read the conversation attachments with HTTP ' + first.http);
  else if (!same(first.attachments, [])) faults.push('after the refused claim the fresh Cockpit session reads the attachments ' + text(first.attachments));
  if (!same(chipFilenames(first.chips), [live.filename])) faults.push('after the refused claim the fresh Cockpit composer offers ' + text(chipFilenames(first.chips)) + ' instead of ' + text([live.filename]));
  if (o.corrected?.http !== 200) faults.push('the corrected claim answered ' + answered(o.corrected));
  else if (!same(o.corrected.files, [live.file])) faults.push('the corrected claim answered the files ' + text(o.corrected.files) + ' instead of ' + text([live.file]));
  if (!same(o.correctedLinks, [live.file])) faults.push('after the corrected claim the conversation holds ' + text(o.correctedLinks) + ' instead of exactly ' + text([live.file]));
  if (!same(o.correctedPending, [])) faults.push('after the corrected claim the composer still lists ' + text(o.correctedPending));
  const second = o.cockpitAfterCorrection ?? {};
  if (second.http !== 200) faults.push('the reloaded Cockpit read the conversation attachments with HTTP ' + second.http);
  else if (!same(second.attachments, [live.file])) faults.push('after the corrected claim the reloaded Cockpit reads the attachments ' + text(second.attachments) + ' instead of ' + text([live.file]));
  if ((second.chips ?? []).length) faults.push('after the corrected claim the reloaded Cockpit composer still offers ' + text(chipFilenames(second.chips)));
  return verdict(2, faults, 'The claim of ' + text(live.filename) + ' together with the removed ' + text(o.stale?.filename) + ' answered 404 with the composer and the conversation unchanged (HTTP and a fresh Cockpit session agree); '
    + 'the corrected claim attached exactly ' + text(live.filename) + ' and emptied the composer.');
}

/** Journey 4. `existing` the entry that already waits ({id, file, filename}); `before` the reader's pending
 *  ids and sorted file ids; `refused` the upload one byte above the limit ({http, code, bytes});
 *  `afterRefusal` the same reads after it; `accepted` the upload exactly at the limit ({http, code, id, file,
 *  filename, size}); `download` the reader's download of it ({http, bytes, sha256}); `expectedSha256` the
 *  digest of the exact-limit bytes; `cockpit` a fresh Cockpit session ({chips}). */
export function judgeOversized(o) {
  const faults = [];
  const existing = o.existing ?? {}, accepted = o.accepted ?? {};
  if (!same(o.before?.pending, [existing.id])) faults.push('before the oversized upload the composer lists ' + text(o.before?.pending) + ' instead of the one pending file');
  if (o.refused?.bytes !== composerLimitBytes + 1) faults.push('the oversized upload had ' + o.refused?.bytes + ' bytes instead of ' + (composerLimitBytes + 1));
  if (o.refused?.http !== 413) faults.push('the upload one byte above 5 MiB answered ' + answered(o.refused) + ' instead of 413');
  if (!same(o.afterRefusal?.pending, o.before?.pending)) faults.push('the refused upload changed the composer from ' + text(o.before?.pending) + ' to ' + text(o.afterRefusal?.pending));
  if (!same(sorted(o.afterRefusal?.files), sorted(o.before?.files))) faults.push('the refused upload changed the stored file ids by ' + text((o.afterRefusal?.files ?? []).filter(id => !(o.before?.files ?? []).includes(id))));
  if (accepted.http !== 201) faults.push('the upload of exactly 5 MiB answered ' + answered(accepted) + ' instead of 201');
  else {
    if (accepted.size !== composerLimitBytes) faults.push('the accepted file reports ' + accepted.size + ' bytes instead of ' + composerLimitBytes);
    if (!identical(o.download, o.expectedSha256) || o.download.bytes !== composerLimitBytes)
      faults.push('the accepted file downloaded with HTTP ' + o.download?.http + ', ' + o.download?.bytes + ' bytes and sha256 ' + text(o.download?.sha256) + ' instead of identical content');
    if (!same(chipFilenames(o.cockpit?.chips), [accepted.filename, existing.filename])) faults.push('the reopened Cockpit composer offers ' + text(chipFilenames(o.cockpit?.chips)) + ' instead of ' + text([accepted.filename, existing.filename]));
  }
  return verdict(3, faults, (composerLimitBytes + 1) + ' bytes answered HTTP 413' + (o.refused?.code ? ' ' + o.refused.code : '') + ' with the composer and the stored file ids unchanged; '
    + composerLimitBytes + ' bytes were accepted and downloaded with the same sha256, and the reopened Cockpit offered ' + text(chipFilenames(o.cockpit?.chips)) + '.');
}
