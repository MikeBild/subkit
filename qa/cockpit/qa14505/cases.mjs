// QA-14505: the pure verdicts of the four cockpit journeys. journey.mjs collects the observations (Cockpit
// in fresh Chromium sessions and HTTP with a second credential); these functions only judge them.
// Expected behaviour: the catalog criteria, apps/engine/src/http/reference/cockpit-branding.en.md
// ("login, email and other clients stay with SubKit"; "An accessible 'powered by SubKit' attribution
// remains even with your own branding") and reference-files-results-signals.en.md, "Files for your next
// chat message" (at most 10 waiting files, one more gets 409 composer_full; `claim` takes
// {conversation_id, ids?}; the list is newest first).
export const ids = [
  'branding-keeps-signed-out-login-at-product-default',
  'branding-preserve-accessible-attribution-after-customization',
  'chat-composer-capacity-recovery-preserves-queue',
  'chat-composer-claim-only-selected-files',
];

export const expected = [
  'A fresh unbranded login retains the SubKit title and does not show the workspace subtitle after customization, while a fresh signed-in Cockpit displays the subtitle.',
  'A fresh signed-in Cockpit session exposes the powered by SubKit credit in its accessibility tree while custom branding is active.',
  'While the list is full, nothing changes partially; after the removal, the list accepts the new file.',
  'Exactly the selected files move to the conversation; the third stays in the composer.',
];

/** The composer holds at most this many waiting files (reference-files-results-signals.en.md). */
export const composerCapacity = 10;

const verdict = (index, faults, actual) => ({
  status: faults.length ? 'failed' : 'passed',
  expected: expected[index],
  actual: faults.length ? faults.join('; ') : actual,
});
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const text = value => JSON.stringify(value ?? null);
const sorted = values => [...(values ?? [])].sort();
/** The credit as a person hears it: whitespace collapsed, case ignored. */
export const exposesCredit = tree => /powered by\s+subkit/i.test(String(tree ?? '').replace(/\s+/g, ' '));
/** A tray chip reads "<filename> · <size>"; the filename is the part before the first separator. */
export const chipFilenames = labels => (labels ?? []).map(label => String(label).split(' · ')[0].trim());

/** Journey 1. `baseline` and `login` are fresh signed-out login pages before and after the branding was saved
 *  ({title, subkit: the page shows SubKit, subtitle: the page shows the workspace subtitle}); `loginHtml` the
 *  same login read over plain HTTP; `save` the PUT answer, `persisted` the second administrator's read-back;
 *  `cockpit` a fresh signed-in member session ({subtitle: visible, title}). */
export function judgeSignedOutLogin(o) {
  const faults = [];
  if (o.save?.http !== 200) faults.push('saving the workspace branding answered HTTP ' + o.save?.http + ' ' + (o.save?.code ?? ''));
  if (o.persisted?.subtitle !== o.subtitle) faults.push('the independent HTTP read-back shows subtitle ' + text(o.persisted?.subtitle) + ' instead of ' + text(o.subtitle));
  if (!/SubKit/.test(o.baseline?.title ?? '')) faults.push('the unbranded login title is ' + text(o.baseline?.title) + ', not a SubKit title');
  if (o.login?.title !== o.baseline?.title) faults.push('after the customization the fresh login title is ' + text(o.login?.title) + ' instead of ' + text(o.baseline?.title));
  if (!o.login?.subkit) faults.push('after the customization the fresh login no longer shows SubKit');
  if (o.login?.subtitle) faults.push('the fresh signed-out login shows the workspace subtitle ' + text(o.subtitle));
  if (o.loginHtml?.subtitle) faults.push('the login HTML served over HTTP contains the workspace subtitle');
  if (o.loginHtml && !/SubKit/.test(o.loginHtml.title ?? '')) faults.push('the login HTML served over HTTP has the title ' + text(o.loginHtml.title));
  if (!o.cockpit?.subtitle) faults.push('the fresh signed-in Cockpit does not display the workspace subtitle ' + text(o.subtitle));
  return verdict(0, faults, 'The fresh login kept the title ' + text(o.login?.title) + ' and no subtitle after revision ' + o.persisted?.revision
    + ' was saved; the fresh signed-in member Cockpit displayed ' + text(o.subtitle) + '.');
}

/** Journey 2. `save` the PUT answer; `persisted` the second administrator's read-back ({subtitle, palette,
 *  revision}); `cockpit` a fresh signed-in session ({branding: the branding this session received from
 *  /v1/cockpit/bootstrap, tree: the accessibility tree of the page as an ARIA snapshot}). */
export function judgeAccessibleAttribution(o) {
  const faults = [];
  if (o.save?.http !== 200) faults.push('saving the custom subtitle and palette answered HTTP ' + o.save?.http + ' ' + (o.save?.code ?? ''));
  if (o.persisted?.subtitle !== o.subtitle || o.persisted?.palette !== o.palette)
    faults.push('the HTTP read-back shows ' + text({ subtitle: o.persisted?.subtitle, palette: o.persisted?.palette }) + ' instead of ' + text({ subtitle: o.subtitle, palette: o.palette }));
  const active = o.cockpit?.branding;
  if (!active?.configured || active.palette !== o.palette || active.revision !== o.persisted?.revision)
    faults.push('the fresh signed-in session received branding ' + text(active) + ', so the custom branding is not active there');
  if (!exposesCredit(o.cockpit?.tree)) faults.push('the accessibility tree of the fresh signed-in Cockpit has no "powered by SubKit" credit');
  return verdict(1, faults, 'With subtitle ' + text(o.subtitle) + ' and palette ' + o.palette + ' saved (revision ' + o.persisted?.revision
    + '), the fresh signed-in Cockpit exposed ' + text(o.cockpit?.credit) + ' in its accessibility tree.');
}

/** Journey 3. `staged` the ten waiting entries in staging order ({id, file, filename}); `full` the reader's tray
 *  before the eleventh attempt ([{id, file, filename}] newest first) and `filesBefore` the member's file ids;
 *  `refused` the eleventh attempt; `afterRefusal` / `filesAfterRefusal` the same reads after it;
 *  `uiFull` the chip labels of the Cockpit composer; `removed` the entry removed in the Cockpit with the
 *  DELETE status the Cockpit got; `afterRemoval` the reader's tray; `retry` the repeated upload;
 *  `afterRetry` the reader's tray; `uiAfterRetry` the chips of the reloaded Cockpit. */
export function judgeCapacityRecovery(o) {
  const faults = [];
  const idsOf = rows => (rows ?? []).map(row => row.id);
  if ((o.staged ?? []).length !== composerCapacity) faults.push('only ' + (o.staged ?? []).length + ' of ten files could be staged');
  if (!same(idsOf(o.full), idsOf(o.staged).reverse())) faults.push('the full composer lists ' + text(idsOf(o.full)) + ' instead of the ten staged entries newest first');
  if (o.refused?.http !== 409 || o.refused?.code !== 'composer_full') faults.push('the eleventh file answered HTTP ' + o.refused?.http + ' ' + (o.refused?.code ?? '') + ' instead of 409 composer_full');
  if (!same(o.afterRefusal, o.full)) faults.push('after the refused eleventh file the composer changed to ' + text(idsOf(o.afterRefusal)));
  if (!same(sorted(o.filesAfterRefusal), sorted(o.filesBefore))) faults.push('the refused eleventh file changed the file inventory by ' + text((o.filesAfterRefusal ?? []).filter(id => !(o.filesBefore ?? []).includes(id))));
  if (!same(chipFilenames(o.uiFull), (o.full ?? []).map(row => row.filename))) faults.push('the Cockpit composer shows ' + text(chipFilenames(o.uiFull)) + ' instead of the ten waiting files');
  if (o.removed?.http !== 204) faults.push('removing an entry in the Cockpit answered HTTP ' + o.removed?.http);
  const remaining = idsOf(o.full).filter(id => id !== o.removed?.id);
  if (!same(idsOf(o.afterRemoval), remaining)) faults.push('after the removal the composer lists ' + text(idsOf(o.afterRemoval)) + ' instead of the other nine');
  if (o.retry?.http !== 201) faults.push('the repeated eleventh file answered HTTP ' + o.retry?.http + ' ' + (o.retry?.code ?? ''));
  else if (!same(idsOf(o.afterRetry), [o.retry.id, ...remaining])) faults.push('after the retry the composer lists ' + text(idsOf(o.afterRetry)) + ' instead of the new file first and the other nine');
  if (o.retry?.http === 201 && !same(chipFilenames(o.uiAfterRetry), (o.afterRetry ?? []).map(row => row.filename)))
    faults.push('the reloaded Cockpit composer shows ' + text(chipFilenames(o.uiAfterRetry)) + ' instead of ' + text((o.afterRetry ?? []).map(row => row.filename)));
  return verdict(2, faults, 'The eleventh file got 409 composer_full with the ten entries and the file inventory unchanged; after removing '
    + text(o.removed?.filename) + ' in the Cockpit the retry was accepted and both the HTTP read-back and the Cockpit show '
    + (o.afterRetry ?? []).length + ' files with ' + text(o.retry?.filename) + ' first.');
}

/** Journey 4. `staged` the three waiting entries ({id, file, filename}); `selected` the two entries claimed in
 *  one documented claim; `before` the conversation's attachments before the claim; `claim` its answer
 *  ({http, files}); `attachments` the conversation's attachment file ids read by the reader; `pending` the
 *  reader's tray ([{id, file}]); `cockpit` the fresh signed-in session on the conversation ({chips: the
 *  composer chip labels, attachments: the file ids of the Cockpit's own attachments read, http}). */
export function judgeClaimSelected(o) {
  const faults = [];
  const chosen = sorted((o.selected ?? []).map(row => row.file));
  const left = (o.staged ?? []).find(row => !(o.selected ?? []).some(pick => pick.id === row.id));
  if ((o.staged ?? []).length !== 3 || chosen.length !== 2 || !left) faults.push('the journey could not stage three files and select two of them');
  if ((o.before ?? []).length) faults.push('the new conversation already had attachments ' + text(o.before));
  if (o.claim?.http !== 200) faults.push('the claim of the two selected files answered HTTP ' + o.claim?.http + ' ' + (o.claim?.code ?? ''));
  else if (!same(sorted(o.claim.files), chosen)) faults.push('the claim answered the files ' + text(sorted(o.claim.files)) + ' instead of ' + text(chosen));
  if (!same(sorted(o.attachments), chosen)) faults.push('the conversation holds ' + text(sorted(o.attachments)) + ' instead of exactly the selected files ' + text(chosen));
  if (!same((o.pending ?? []).map(row => [row.id, row.file]), left ? [[left.id, left.file]] : [])) faults.push('the composer holds ' + text(o.pending) + ' instead of only the third file');
  if (o.cockpit?.http !== 200) faults.push('the fresh Cockpit session read the conversation attachments with HTTP ' + o.cockpit?.http);
  else if (!same(sorted(o.cockpit.attachments), chosen)) faults.push('the fresh Cockpit session reads the conversation attachments ' + text(sorted(o.cockpit.attachments)) + ' instead of ' + text(chosen));
  if (!same(chipFilenames(o.cockpit?.chips), left ? [left.filename] : [])) faults.push('the fresh Cockpit composer shows ' + text(chipFilenames(o.cockpit?.chips)) + ' instead of only ' + text(left?.filename));
  return verdict(3, faults, 'The claim moved exactly ' + text((o.selected ?? []).map(row => row.filename)) + ' to the conversation (HTTP read-back and the fresh Cockpit session agree); '
    + text(left?.filename) + ' stayed alone in the composer.');
}
