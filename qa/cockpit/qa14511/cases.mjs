// QA-14511: the pure verdicts of the two chat composer journeys. journey.mjs collects the observations
// (Cockpit in Chromium sessions and HTTP with a second credential); these functions only judge them.
// Expected behaviour: the catalog criteria and apps/engine/src/http/reference/reference-files-results-signals.en.md,
// "Files for your next chat message": POST takes {"$file": "<file id>"} for a file that already exists and
// answers {id, file, staged_at, expires_at}; a file waits for 24 hours; staging the same file again only renews
// its time; only you see, take or remove your own waiting files.
import { createHash } from 'node:crypto';

export const ids = [
  'chat-composer-remove-one-pending-entry-without-deleting-original',
  'chat-composer-restage-renews-without-duplicate',
];

export const expected = [
  'The other entry stays pending and both original files remain readable.',
  'The pending file stays unique (no duplicate pending entry) and its expiry is extended.',
];

/** "A file waits for 24 hours." */
export const stagingWindowMs = 24 * 60 * 60 * 1000;
/** How far a renewed expiry may be from "24 hours after the stage was sent" (request time, clock reads). */
export const expiryToleranceMs = 2 * 60 * 1000;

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
const success = reply => typeof reply?.http === 'number' && reply.http >= 200 && reply.http < 300;
/** A download that answered 200 with exactly the expected bytes. */
const identical = (download, digest) => download?.http === 200 && download.sha256 === digest;
const instant = value => (typeof value === 'string' ? Date.parse(value) : NaN);

/** Journey 1. `keep` / `discard` the two HTTP stages ({http, id, file, filename}); `chipsBefore` the open
 *  composer's chips; `removed` the Cockpit's own DELETE after the click on the discard chip's remove button
 *  ({http, id: the entry id in its path} or null without one); `chipsAfter` the same composer afterwards;
 *  `pending` the pending ids the member's reader key lists; `files` the member's file ids (reader key);
 *  `downloads.keep` / `downloads.discard` the reader's downloads ({http, sha256}); `expectedSha256.keep` /
 *  `.discard` the digests of the staged bytes; `cockpit` a fresh Cockpit session ({chips}). */
export function judgeRemoveOne(o) {
  const faults = [];
  const keep = o.keep ?? {}, discard = o.discard ?? {};
  const downloads = o.downloads ?? {}, digests = o.expectedSha256 ?? {};
  for (const [label, row] of [['keep', keep], ['discard', discard]])
    if (row.http !== 201) faults.push('staging the ' + label + ' file answered ' + answered(row));
  if (!same(sorted(chipFilenames(o.chipsBefore)), sorted([keep.filename, discard.filename])))
    faults.push('before the removal the composer offers ' + text(chipFilenames(o.chipsBefore)) + ' instead of both staged files');
  if (!o.removed) faults.push('the Cockpit sent no removal of ' + text(discard.filename) + ' after the click on its remove button');
  else {
    if (o.removed.id !== discard.id) faults.push('the Cockpit removed the entry ' + text(o.removed.id) + ' instead of ' + text(discard.id));
    if (!success(o.removed)) faults.push("the Cockpit's removal of " + text(discard.filename) + ' answered ' + answered(o.removed));
  }
  if (!same(chipFilenames(o.chipsAfter), [keep.filename])) faults.push('after the removal the composer offers ' + text(chipFilenames(o.chipsAfter)) + ' instead of ' + text([keep.filename]));
  if (!same(o.pending, [keep.id])) faults.push('the independent HTTP read lists the pending ids ' + text(o.pending) + ' instead of exactly the other entry ' + text([keep.id]));
  for (const [label, row, download, digest] of [['other', keep, downloads.keep, digests.keep], ['removed', discard, downloads.discard, digests.discard]]) {
    if (!(o.files ?? []).includes(row.file)) faults.push("the member's files no longer contain the " + label + ' original ' + text(row.filename));
    if (!identical(download, digest)) faults.push('the ' + label + ' original ' + text(row.filename) + ' downloaded with HTTP ' + download?.http + ' and sha256 ' + text(download?.sha256) + ' instead of ' + text(digest));
  }
  if (!same(chipFilenames(o.cockpit?.chips), [keep.filename])) faults.push('a fresh Cockpit session offers ' + text(chipFilenames(o.cockpit?.chips)) + ' instead of ' + text([keep.filename]));
  return verdict(0, faults, 'The Cockpit removed ' + text(discard.filename) + ' (HTTP ' + o.removed?.http + ') and kept offering ' + text(keep.filename)
    + '; the reader key listed only that pending entry, both originals stayed in the files and downloaded with identical bytes, and a fresh Cockpit session offered only ' + text(keep.filename) + '.');
}

/** Journey 2. `original` the first stage ({http, id, file, filename}); `claimed` its claim into a new
 *  conversation ({http, files}); `pendingAfterClaim` the reader's pending ids afterwards; `first` / `second`
 *  the two stages of the same file id ({http, code, id, file, expiresAt, sentAt: ms when the request left});
 *  `pending` the reader's pending entries afterwards ([{id, file, expiresAt}]); `links` the conversation's
 *  file ids (reader key); `download` the reader's download ({http, sha256}); `expectedSha256` the digest of
 *  the staged bytes; `cockpit` a fresh Cockpit session ({chips}). */
export function judgeRestage(o) {
  const faults = [];
  const original = o.original ?? {}, first = o.first ?? {}, second = o.second ?? {};
  if (original.http !== 201) faults.push('staging the file answered ' + answered(original));
  if (o.claimed?.http !== 200) faults.push('claiming the file into the conversation answered ' + answered(o.claimed));
  else if (!same(o.claimed.files, [original.file])) faults.push('the claim attached ' + text(o.claimed.files) + ' instead of ' + text([original.file]));
  if (!same(o.pendingAfterClaim, [])) faults.push('after the claim the composer still lists ' + text(o.pendingAfterClaim));
  for (const [label, row] of [['first', first], ['second', second]]) {
    if (!success(row)) faults.push('the ' + label + ' stage of the claimed file answered ' + answered(row));
    else if (row.file !== original.file) faults.push('the ' + label + ' stage of the claimed file answered the file ' + text(row.file) + ' instead of ' + text(original.file));
  }
  if (success(first) && success(second)) {
    if (!first.id || second.id !== first.id) faults.push('staging the file once more answered the pending id ' + text(second.id) + ' instead of renewing ' + text(first.id));
    const before = instant(first.expiresAt), after = instant(second.expiresAt);
    if (!(after > before)) faults.push('staging the file once more moved the expiry from ' + text(first.expiresAt) + ' to ' + text(second.expiresAt) + ' instead of extending it');
    const due = (second.sentAt ?? NaN) + stagingWindowMs;
    if (!(Math.abs(after - due) <= expiryToleranceMs)) faults.push('the renewed expiry ' + text(second.expiresAt) + ' is not 24 hours after the second stage');
  }
  const pending = o.pending ?? [];
  if (pending.length !== 1) faults.push('the independent HTTP read lists ' + pending.length + ' pending entries ' + text(pending.map(row => row.id)) + ' instead of exactly one');
  if (pending.filter(row => row.file === original.file).length > 1) faults.push('the independent HTTP read lists the file ' + text(original.file) + ' ' + pending.filter(row => row.file === original.file).length + ' times');
  const entry = pending[0];
  if (pending.length === 1) {
    if (entry.id !== second.id || entry.file !== original.file) faults.push('the independent HTTP read lists the entry ' + text(entry.id) + ' for the file ' + text(entry.file) + ' instead of ' + text(second.id) + ' for ' + text(original.file));
    if (instant(entry.expiresAt) !== instant(second.expiresAt)) faults.push('the independent HTTP read shows the expiry ' + text(entry.expiresAt) + ' instead of the renewed ' + text(second.expiresAt));
  }
  if (!same(o.links, [original.file])) faults.push('the conversation holds ' + text(o.links) + ' instead of exactly the claimed file ' + text([original.file]));
  if (!identical(o.download, o.expectedSha256)) faults.push('the file downloaded with HTTP ' + o.download?.http + ' and sha256 ' + text(o.download?.sha256) + ' instead of ' + text(o.expectedSha256));
  if (!same(chipFilenames(o.cockpit?.chips), [original.filename])) faults.push('a fresh Cockpit session offers ' + text(chipFilenames(o.cockpit?.chips)) + ' instead of exactly one ' + text(original.filename));
  return verdict(1, faults, 'After the claim, ' + text(original.filename) + ' was staged twice: both answers named the same file and the same pending id, and the expiry moved from '
    + text(first.expiresAt) + ' to ' + text(second.expiresAt) + '. The reader key listed exactly that one entry with the renewed expiry, the conversation kept the file with identical bytes, and a fresh Cockpit session offered one chip.');
}
