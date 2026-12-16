# QA-1 language diagnostic capture

Current navigation plan: see **v523: native application menu** below. Earlier
sections record the diagnostic iterations; entry markers are now observations,
not a prerequisite for invoking the native Settings menu.

The owner approved an observation-only build on 2026-12-14. The reader and
classifier stay unchanged until a new signed v14.11.2 run supplies real evidence.

`driver.swift` records bounded language-labelled AX elements and their immediate
parents/children, independent of the existing toggle-role selector. It retains
roles, known language labels, selection attribute values/types and the first
missing reader prerequisite. Unknown text is redacted; full window dumps,
profiles, console contents and screenshots are not added to the archive.

`run.py` projects these details for language steps into the language case's
`result.json`. The existing `desktopReceipt` adapter copies that case into the
already uploaded `receipts.json`, beside the release identity. Each observation
has a phase and step index; the first failed step is recorded separately.

Tests replay a driver failure through the real case boundary, check sanitization
and unchanged inconclusive classification, and verify the receipt adapter retains
the diagnostics. Native driver self-tests cover label/value projection; Swift
compilation and actual AX capture require the owner's macOS run.

Delivery parts: (1) push diagnostic capture with green factory checks; owner runs
only desktop-language-persists on signed v14.11.2 and retains the new run as a
separate evidence source; (2) repair the reader from that observation and rerun
native acceptance. No workflow dispatch or remote runner is used by this job.

## v277: Settings navigation boundary

Run 49386271284 at 5f21dc3 reports no language candidates; it does not prove
Settings opened. Add a non-product `verify_settings` AX checkpoint after the
shortcut in both phases. Require the launch-at-login and notifications labels
in the same window, independently of language controls. These labels come from
signed product commit 50198ff74001851b9c81e5db90b7ba839f864ed0, Settings.tsx and
shared/i18n.ts. A menu item named Settings alone cannot satisfy the checkpoint.
Record bounded marker IDs and role counts per window without arbitrary text,
alongside the existing filtered language candidates, even when navigation fails.
Keep the control reader and verdict rules unchanged until actual controls are
observed. Tests cover receipt retention, redaction and inconclusive navigation.

Part 1 publishes this changed driver and checkpoint with green local checks.
Part 2 requires the owner-coordinated Apple Silicon run on v14.11.2, DMG SHA-256
e683638a8266157332c6e8f0e941bc16e432373c8a7e1fdca82b3e725b683e02.
Use the new receipt to repair navigation or selection based on observed roles;
then exercise change, separate-process reopen, persistence and restoration, and
both exact-ID commands separately. Do not retry the old driver or claim a native
pass from fixture tests. No workflow dispatch or sofakit-remote is used here.

The checkpoint also records allowlisted welcome/connect-form markers, so an
absent Settings marker can be compared with the visible entry surface. Per-window
role counts are capped at 40 roles and 2,500 elements, across at most eight
windows. No window titles, field contents or unknown labels enter this projection.

## Part 2: readiness before navigation

Owner-supplied run 49399785243 (driver 9efc751, artifact 16813435322)
observed only AXWindow=1, AXGroup=9, AXButton=3, with no known surface marker.
This does not identify a Settings or language defect. `attach` waits for native
window existence only, whereas other journeys wait for rendered welcome text;
`wait_text` refreshes Electron accessibility but `verify_settings` did not.
The pinned menu model binds Command-comma to Settings; its localized welcome
labels are already in the diagnostic allowlist.

Add `navigate_settings` in both language phases: poll for a known rendered entry
surface with refreshed accessibility, require foreground and event permission,
post Command-comma once, and poll for the independent Settings markers. Retain
bounded before/after surfaces and boolean navigation milestones in the archived
receipt, including failures before shortcut delivery. Keep `verify_settings` as
a separate readback before the unchanged reader. Never infer a control role or
selection from the blank tree. Mechanism failures remain inconclusive.

Tests exercise receipt projection/redaction and failed readiness classification;
native self-tests cover readiness marker decisions. This Linux delivery cannot
compile AppKit or confirm the cause in the signed session. The next coordinated
run must use this changed SHA and the same exact product pin. It must determine
whether readiness, shortcut delivery, Settings, or language selection is the
first missing boundary, then exercise the full flow and both exact-ID commands.

On an unobserved entry or Settings surface, one OCR observation also retains
only known marker IDs, explicitly marked `visual_source=ocr`. It never satisfies
the AX readiness/checkpoint or changes the verdict. This distinguishes a known
visible surface with missing AX content from an entirely unidentified surface
without exporting arbitrary screen text or adding screenshots to the archive.

The artifact was downloaded and inspected in this part: ZIP SHA-256
43e00174f0cfb982f5f1b96396ebff705acefbd77d1c438137653e9fb0bf11b8.
It contains the same three summary files as earlier runs. Its receipt confirms
phase 0/index 2 verify_settings, no markers or controls, successful teardown,
and the pinned release identity; it contains no post-shortcut screenshot.

## Native preflight version boundary

Run 49405832470 reached the child version guard without recording its operands.
The wrapper checks `QA_RELEASE.version`; `run.py` checks the inherited
`QA_VERSION`. Record the child's expected string, the plist value representation
and Python type, selected bundle basename and equality outcome before that guard.
Bound representations to 256 characters; export no bundle parent path or environment.
Write `evidence/desktop-preflight.json` and copy it into the already archived
`receipts.json` as `preflight`, including when there are zero native cases.
The equality check, signature/digest checks and reader remain unchanged.
Tests drive `main` with real plist fixtures and a mocked compiler boundary for
matching, mismatching and non-string values, plus receipt export on early exit.
The next owner-coordinated run uses the changed SHA and the same v14.11.2 pin;
this instrumentation does not establish a native language or release defect.

## v362: hosted wrapper decision

The hosted catalog enters local.py before run.py; its preinstalled-bundle guard
can exit before either subject or inner preflight exists. Persist a separate
desktop-outer-preflight.json before that guard, and export it as outer_preflight
in receipts.json. Retain only codesign status/exit code, expected version, typed
bounded plist representation, bundle basename, selected cases and version match.
Do not export subprocess output or parent paths. Keep inner preflight separate.

Tests exercise real plist files with codesign and child processes replaced at the
OS boundary: signature failure with matching version, version mismatch with valid
signature, non-string version, both failures, and success. Verify early exits
never launch the child, preserve the hosted bundle and retain evidence; success
still checks the digest and reaches the child. Receipt integration covers zero
cases and preserves both preflight records. Publish for one owner-coordinated
v14.11.2 language run; only its new observations can resolve the native rejection.

## v420: isolated immutable release and restart binding

For selections containing the language case, local.py prepares the pinned release
in a new owned runtime, mounts its verified DMG read-only, and launches the app
from that mount. The startup-smoke bundle is never used or modified. Evidence is
copied back to the official evidence directory before owned mount/runtime cleanup.
The existing wrapper signature/version/digest and child preflight still run.
Each language phase verifies the resolved app path, identifier, executable name,
executable digest, version and strict signature before launch and after stopping.
A changed identity stops the case as inconclusive and cannot pass. These bounded
observations remain in result.json. The updater cannot write the mounted bundle.
Tests replay stable and changed-version/signature/executable boundaries and
exercise isolated preparation with a preexisting changed smoke bundle. Native
mounting and the Settings flow require the coordinated signed Apple Silicon run.

## Supported entry activation after run 49453688072

The pinned source handles subkit://open in index.ts open-url and shell.ts
handleDeepLink/open, revealing and rendering the connection surface. The failing
run waited for rendered entry markers before navigation activation. Target the
supported URL at the already verified running bundle using LaunchServices,
require the returned PID and bundle to match, then require foreground visibility
and the existing AX entry/Settings markers. Never route through the default URL
handler, which could select the smoke-test copy. Retain bounded before/after
window counts, web-area presence, activation outcomes and allowlisted AX markers.
No unknown window titles, URLs or content are exported. Missing visibility or
routing remains inconclusive. The same path executes after the profile restart;
identity/signature guards and all language assertions remain intact.

Test receipt redaction and each missing activation boundary, then the existing
stable/changed identity and language readback replays. A Swift replay of the actual navigation branch covers
activation-before-readiness ordering with native boundary doubles. Publish the changed driver for the owner's
signed v14.11.2 run; Linux cannot establish the product cause or native success.

## v523: native application menu

The hosted marker-free visible window must not gate the independent native Settings
command. After verified activation, retain the first AX surface and require a
visible window. Inspect the confirmed PID's application menu, select only a unique
Settings item with AXEnabled true, and perform AXPress. Missing, ambiguous,
disabled and unsuccessful actions remain distinct inconclusive observations.
Require visible Settings markers after the action, then keep the existing selected
language, restart identity, persistence and restoration readbacks unchanged.
Replay the observed empty entry with a working menu, missing/ambiguous/disabled
menus and absent Settings readback. Export only bounded menu counts and outcomes.

## v579: shared isolation and post-menu capture boundary

Both selected QA-1 cases must enter a fresh read-only pinned DMG runtime.
The wrapper and child currently discover the same runtime app; invitation alone
bypasses isolation, allowing in-place drift between observations. There is no
evidence of a different path being selected or of which process changed it.
Extend the existing isolation and before/after identity guard to invitation,
retaining outer/inner version observations and per-case checks.

The language receipt establishes a successful menu press, then missing Settings
AX markers. Empty OCR markers currently conflate capture failure, OCR failure,
and successful recognition without known labels. Retain bounded per-window
capture/recognition outcomes and text counts, never arbitrary text or images.
These diagnostics cannot satisfy the AX checkpoint. Tests cover invitation
isolation and identity mutation, diagnostic retention, and existing menu controls.
Publish this coherent repair/diagnosis part; the owner must coordinate changed
singletons before an evidence-grounded Settings repair or native pass is possible.

## v663 teardown correction

Both isolated case commands must publish cleanup observations outside the owned
runtime after detach and deletion. Copy diagnostic evidence without profiles,
raw console files or symlinks. Preserve per-case observations and original failed
verdicts; incomplete case cleanup makes an otherwise passing case inconclusive.
The wrapper checks case teardown and actual residual paths, returns nonzero on
incomplete cleanup, and records the final aggregate teardown. The Desktop adapter
also rejects nonzero execution or explicit case cleanup failure as verified cleanup.
Tests cover each singleton with clean teardown, profile-only failure, detach failure,
and a real non-root permission error removing an owned directory.

## v773: bounded manual accessibility recovery

Compare normal-desktop-signin.swift's post-window off/on recovery with nightly's
true-only refresh. After the unique Settings press, preserve the first surface.
Only if web content is absent, attempt at most three off/on cycles on the confirmed
PID and resolved QA_TESTED_APP_BUNDLE. Recheck identity before each write. Use one
navigation deadline shared by activation, visibility, recovery and Settings wait.
Retain numeric AX status and bounded web-area/marker counts before/after each
cycle in the official case receipt; never export raw text. Failed writes and
identity changes stop recovery inconclusively. Web presence alone cannot pass.
Replay the production branch with successful recovery, persistent empty AX,
unrelated web content, wrong identity, failed writes and exhausted time controls.
Preserve invitation, identity binding across restart, selected-state assertions,
cleanup and connector navigation. Native effectiveness awaits signed coordination.

## German invitation correction

The owner observed the registered invitation case stopping at its English-only
welcome selector on signed v14.11.2. Limit the repair to that case's phase:
use the exact EN/DE welcome.title, welcome.invite, welcome.invite.label,
welcome.invite.open and welcome.invite.invalid strings from product commit
50198ff74001851b9c81e5db90b7ba839f864ed0. Preserve step order, mandatory error
assertion, English source citation, both writes and independent field readback.
Keep shared selectors, other journeys, driver privacy and teardown untouched.
Regression tests exercise the registered phase's selectors for each locale,
including both writes and readback, and retain negative readback checks.
Native results from the owner's comparison patch are not evidence for this head.
