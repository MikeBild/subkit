// QA-14526: the pure verdicts of the two cockpit journeys. journey.mjs collects the observations; these functions only
// judge them. Expected behaviour: the catalog criteria, apps/engine/src/http/reference/cockpit-branding.en.md (every
// logo is stored again as a still PNG of at most 512 pixels per edge; logo reads are bound to the revision) and
// settings.en.md (`llm.context_1m`, boolean, default false).
export const ids = [
  'cli-stale-branding-logo-revision-preserves-local-copy',
  'cockpit-activate-and-reopen-setting',
];

export const expected = [
  'An explicitly obsolete logo revision yields HTTP 404, preserving the existing destination. The current revision returns the same normalized PNG in an independent authenticated HTTP read and CLI export.',
  'After the changed revision is activated, the Engine reports the value true for llm.context_1m. After a reload, the Cockpit shows the same value.',
];

/** The longest edge of a stored logo (cockpit-branding.en.md). */
const MAX_EDGE = 512;

const text = value => JSON.stringify(value ?? null);
const verdict = (index, faults, actual) => ({
  status: faults.length ? 'failed' : 'passed',
  expected: expected[index],
  actual: faults.length ? faults.join('; ') : actual,
});
const normalized = image => image?.png === true && image.width > 0 && image.height > 0 && Math.max(image.width, image.height) <= MAX_EDGE;

/** The statuses of the logo downloads that the CLI made since `since`, in order, from the Engine's own log. The CLI
 *  names its requests with trace ids that start with `cli-`. */
export function cliLogoRequests(log, since) {
  return log.split('\n').flatMap(line => {
    try { return [JSON.parse(line)]; } catch { return []; }
  }).filter(event => event?.action === 'request.completed' && event.method === 'GET' && event.path === '/v1/tenant/branding/logo'
    && event.ts >= since && String(event.trace_id ?? '').startsWith('cli-')).map(event => event.status);
}

/** Journey 1. Images are {sha256, png, width, height}; a missing file is null. `originalHttp`, `obsoleteHttp` and
 *  `currentHttp` are an invited member's own downloads; `originalCli`, `obsoleteCli` and `currentCli` the CLI exports to
 *  one destination; `before`, `afterObsolete` and `currentLocal` that destination after each export; `cliStatuses` what
 *  the Engine log says the CLI received; `cockpit` the logo in the member's installed Cockpit. */
export function judgeStaleLogo(o) {
  const faults = [];
  if (o.originalHttp?.status !== 200 || o.originalCli?.exit !== 0 || !o.before || o.before.sha256 !== o.originalHttp.sha256)
    faults.push('the first CLI export (exit ' + o.originalCli?.exit + ', file ' + text(o.before?.sha256) + ') does not match the member\'s download (HTTP ' + o.originalHttp?.status + ', ' + text(o.originalHttp?.sha256) + ')');
  if (!(o.revisions?.current > o.revisions?.obsolete)) faults.push('the second logo got no new revision: ' + text(o.revisions));
  if (o.obsoleteHttp?.status !== 404) faults.push('the member\'s read of the obsolete revision answered HTTP ' + o.obsoleteHttp?.status + ' instead of 404');
  if (text(o.cliStatuses) !== '[200,404,200]') faults.push('the Engine log shows the CLI requests answered ' + text(o.cliStatuses) + ' instead of [200,404,200]');
  if (o.obsoleteCli?.exit === 0) faults.push('the CLI export of the obsolete revision exited 0');
  if (!o.before || o.afterObsolete?.sha256 !== o.before.sha256) faults.push('the refused export changed the existing file from ' + text(o.before?.sha256) + ' to ' + text(o.afterObsolete?.sha256));
  if (o.currentHttp?.status !== 200) faults.push('the member\'s read of the current revision answered HTTP ' + o.currentHttp?.status);
  else {
    if (!normalized(o.currentHttp)) faults.push('the current logo is not a normalized PNG: ' + text(o.currentHttp));
    if (o.currentHttp.sha256 === o.originalHttp?.sha256) faults.push('the current revision is still the obsolete logo');
  }
  if (o.currentCli?.exit !== 0) faults.push('the current export exited ' + o.currentCli?.exit);
  if (!o.currentLocal || o.currentLocal.sha256 !== o.currentHttp?.sha256)
    faults.push('the current export is ' + text(o.currentLocal?.sha256) + ' instead of the member\'s download ' + text(o.currentHttp?.sha256));
  if (!o.cockpit?.visible || o.cockpit.revision !== o.revisions?.current || o.cockpit.sha256 !== o.currentHttp?.sha256)
    faults.push('the member\'s Cockpit displays ' + text(o.cockpit) + ' instead of the logo of revision ' + o.revisions?.current);
  return verdict(0, faults, 'Revision ' + o.revisions?.obsolete + ' answered 404 to the CLI and to the member after revision '
    + o.revisions?.current + ' was published, and the exported file kept its hash. The current export, the member\'s HTTP download and the logo in the member\'s installed Cockpit are the same '
    + o.currentHttp?.width + 'x' + o.currentHttp?.height + ' PNG.');
}

/** Journey 2. `before`, `after` and `final` are a second administrator's HTTP reads ({value: the effective
 *  llm.context_1m, active and saved: the runtime revisions}) before the change, after the activation and after the
 *  reload; `before.shown` and `reloaded.shown` the state of the Cockpit switch; `save` the answers to the Cockpit's own
 *  save ({patch, saved}) and activation ({activate, activated}). */
export function judgeActivatedSetting(o) {
  const faults = [];
  if (o.before?.value !== false || o.before?.shown !== false)
    faults.push('before the change the Engine reports ' + text(o.before?.value) + ' and the Cockpit shows ' + text(o.before?.shown) + ' instead of false');
  if (o.save?.patch !== 200) faults.push('saving answered HTTP ' + o.save?.patch);
  if (o.save?.activate !== 200) faults.push('activating revision ' + o.save?.saved + ' answered HTTP ' + o.save?.activate);
  else if (o.save.activated !== o.save.saved) faults.push('the Cockpit activated revision ' + o.save.activated + ' instead of the changed revision ' + o.save.saved);
  if (o.after?.value !== true) faults.push('after the activation the Engine reports ' + text(o.after?.value) + ' instead of true');
  if (o.after?.active !== o.save?.saved) faults.push('the active revision is ' + o.after?.active + ' instead of ' + o.save?.saved);
  if (o.reloaded?.shown !== true) faults.push('the reloaded Cockpit shows ' + text(o.reloaded?.shown) + ' instead of true');
  if (o.final?.value !== true) faults.push('after the reload the Engine reports ' + text(o.final?.value) + ' instead of true');
  return verdict(1, faults, 'The Cockpit saved and activated revision ' + o.save?.saved
    + '. A second administrator read llm.context_1m over HTTP as false before and true after the activation, and the reloaded Cockpit showed the switch on.');
}
