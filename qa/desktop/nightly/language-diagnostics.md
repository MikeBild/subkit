# QA-1 language diagnostic capture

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
