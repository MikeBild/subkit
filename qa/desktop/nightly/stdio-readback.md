# Stdio tool disclosure readback (#1453)

The stdio journey opens Tools after the explicit command grant, opens the
“Environment names” tool, and runs `stdio_tool_details`. This operation waits
for exactly one native dialog/sheet containing that exact title and exactly
one enabled Details control inside it. It never uses the background connector
Details, a positional index, or OCR as a substitute. The scoped readback must
contain both “Name on the server” and the standalone `env_dump` string.

The transcript records the dialog, candidate and selected-control attributes,
the pre-press subtree, press method, post-press text, disclosure state and exact
name visibility. All persisted sheet labels use the five-label synthetic allowlist.
This journey records no diagnostic images, raw AX text dumps or app console text. A missing/ambiguous dialog is a driver
failure; it does not establish a product defect. The independent Engine log
and fixture start journal remain separate evidence.

## Regression and native verification

Run `python3 -m unittest discover -s qa/desktop/nightly -p stdio_details_test.py`
and `python3 -m unittest discover -s qa/desktop/nightly -p test_stdio.py`.
The Swift replay executes the registered journey operation and real driver
selector/readback with synthetic AX primitives, in both Details candidate
orders, with missing/duplicate sheets, duplicate controls, an unresponsive
disclosure and a near-match technical name. On Linux, install the pinned replay
compiler once with `bash qa/desktop/nightly/tests/run-swift-replay.sh --install`.

The replay cannot prove native AX exposure or rendering. Rerun the stdio case
on signed macOS arm64 with the synthetic env-dump fixture. Require the exact
command, no start before Allow, a same-connector owner grant and post-grant
handshake, independent post-grant inspect HTTP 200, the visible title and exact
server name in the tool sheet. Inspect the allowlisted selected control context.
If it fails, retain the filtered transcript alongside
the independent Engine log; do not treat an AX press acknowledgement as proof
that the disclosure opened.

## Original evidence (retain under its original driver)

- v14.11.7, driver `51a6c4e593dc9276ccec3c1ef3834cb229b73872`:
  https://github.com/MikeBild/subkit/actions/runs/49349558288
- v14.11.8, identical driver:
  https://github.com/MikeBild/subkit/actions/runs/49361175480
- Original native transcript:
  https://github.com/MikeBild/subkit/issues/1453/artifacts/7

The latter records two Details matches at step 45 and no `env_dump` at step
46. It does not identify which candidate was pressed or prove a Cockpit defect.
This fix adopts only the stdio Tools navigation/readback overlap from #1446;
its sibling cases and original receipts are unchanged.

## Evidence-only follow-up (owner decision, 2026-12-14)

The stdio onboarding now matches comparison driver `2dfcd2bc1`; no sibling
journey is imported. Immediately after the tool-row press, `stdio_ax_observation`
collects a breadth-first forest rooted at the application windows, before either Details
control can be selected. It does not depend on dialog roles. The existing
selector and all grant, inspect and exact-name assertions remain unchanged.

The observation contains at most 512 nodes at depth 40, with explicit truncation.
Each node has an index, parent index (-1 for the root), AX role/subrole, exact
allowlisted synthetic labels, and AXExpanded (boolean or `unknown` when absent).
Only “Environment names”, “Details”, “Name on the server”, “env_dump” and
“Copy identifier” are retained as labels. Arbitrary values and user text are
not serialized. `synthetic_title_prefix` records only whether a composite label
starts with the fixture title followed by whitespace, without retaining its
description. It is diagnostic metadata, not an exact-name assertion. No additional image is captured by this operation.

`stdio_ax_observation` is retained in the transcript captures, result.json and
as a separate field on the official spec-results.json case, outside the summary
length limit, even if the unchanged selector subsequently fails. A truncated
observation or missing label does not prove that a region is absent.

Run `python3 -m unittest discover -s qa/desktop/nightly -p stdio_observation_test.py`
for the capture placement, bounded tree, privacy and official receipt regression.
The owner will coordinate one signed v14.11.8 macOS run using the published
factory commit. That receipt must establish actual native ancestry before a
selector correction; this deliverable does not establish product acceptance.

## Privacy correction (2026-12-16)

The stdio-only driver environment disables window captures and OCR image creation
at source, including generic failure and journey screenshot calls. Other journeys
keep their existing behavior. The transcript projects generic steps to machine
outcomes and retains only filtered stdio diagnostics. Command readback retains only
the exact synthetic command from the journey's assertion; arbitrary dialog text
is discarded. The Python assertion boundary also filters tool-screen labels before
result.json and the official receipt are written. App console output is discarded
for this case; independent Engine requests and fixture-start proof remain available.

Run `python3 -m unittest discover -s qa/desktop/nightly -p stdio_privacy_test.py`.
The regression exercises success, missing readback and timeout evidence with harmless
sentinels, compiled native diagnostic and transcript projections, image guards and
complete official receipt serialization. Positive exact-name/inspect proof and
negative selector/readback controls remain mandatory. The signed result at
`e81b4997d4413ede109551d7ee353732093f759c` is historical only; the published privacy
correction needs an independent signed v14.11.8 retest. No hosted dispatch is made
by the worker.
