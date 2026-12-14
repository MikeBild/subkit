# Stdio tool disclosure readback (#1453)

The stdio journey opens Tools after the explicit command grant, opens the
“Environment names” tool, and runs `stdio_tool_details`. This operation waits
for exactly one native dialog/sheet containing that exact title and exactly
one enabled Details control inside it. It never uses the background connector
Details, a positional index, or OCR as a substitute. The scoped readback must
contain both “Name on the server” and the standalone `env_dump` string.

The transcript records the dialog, candidate and selected-control attributes,
the pre-press subtree, press method, post-press text, disclosure state and exact
name visibility. Before/after screenshots supplement the driver's existing
failure screenshot and AX text dump. A missing/ambiguous dialog is a driver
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
server name in the tool sheet. Inspect the selected control context and both
screenshots. If it fails, retain the transcript and failure screenshot alongside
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
