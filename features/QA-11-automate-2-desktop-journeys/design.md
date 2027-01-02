# QA-11 design: two signed-in tray journeys in the macOS Desktop suite

## Target (binding answer, option 1)

Both journeys run in the existing `desktop-nightly` suite (`qa/desktop/nightly/local.py`, platform
`macos-arm64`, subjects `release`) against the latest signed macOS arm64 release. The suite already
verifies the DMG digest and records the release tag, DMG SHA-256 and product commit in
`desktop-subject.json`. At build time the latest release is `v14.12.4` at
`ce61e8261c722e1ff9c16377804d671ea6003edf`; every quoted guide and UI-copy line below exists at that commit.

Local run (AC-3):

```sh
bun qa/runner/cli.ts run --target v14.12.4 --platform macos-arm64 --only chat-first-11-tray-capture-offline-queued
bun qa/runner/cli.ts run --target v14.12.4 --platform macos-arm64 --only chat-first-13-desktop-tray-report-problem
```

On any other host the suite exits 77 and the runner reports the suite `blocked`.

## Journeys

Both are signed in through the existing bundled-Engine sign-in fixture (`signin_fixture=True`: connect,
browser sign-in, “Device registered”), then relaunch the same profile signed in. Each run writes a
per-run nonce (`{nonce}`) into the note or report so the HTTP readback finds exactly its own item.

| Journey | Desktop channel (native Accessibility) | Independent channel |
| --- | --- | --- |
| `chat-first-11-tray-capture-offline-queued` | Phase 1 starts with the fixture Engine stopped; Quick note … in the menu bar (asserted enabled), type the note, Into the inbox, read the menu bar; the Engine is started again and the same process keeps running until the note is in the Inbox or 75 s are over (the app waits up to 60 s between two attempts) | `GET /v1/intake/items` + each item reopened: exactly one item carries the nonce |
| `chat-first-13-desktop-tray-report-problem` | Report a problem… in the menu bar (asserted), the support card (“Describe briefly what isn’t working.”) opens in the chat, describe, Send, the card says “Sent” | `GET /v1/intake/items?category=feedback` + reopen: exactly one feedback item carries the nonce and its diagnostics read `- Client: desktop` |

“The tray shows the waiting capture” is decided by comparing the menu bar titles before (signed in,
online) and after the offline capture: a new entry must name a note/capture and that it waits
(`tray_journeys.waiting_capture_entries`). A connection status alone does not count.

## Harness changes (all under `qa/`)

- `qa/desktop/nightly/tray_journeys.py`: pure verdicts and the HTTP readback (Bearer key).
- `qa/desktop/nightly/journeys.py`: two `Journey` fields, `http_readback` and `engine_outage`, and the two journeys.
- `qa/desktop/nightly/run.py`: `engine_control` (`$QA_SIGNIN_ENGINE_CONTROL stop|start`, always restarted in
  `finally`), `run_steps` on the running process after the restart, `http_readback` (polls up to 30 s, then
  reads once more so a late duplicate is counted), `{nonce}` placeholder, and skip reasons when the fixture
  provides no readback key (`QA_SIGNIN_READBACK_KEY`) or no Engine control.
- `qa/desktop/nightly/provenance.py`: the new module is a harness file.
- `qa/journeys/catalog.json`: both journeys `automated` in `desktop-nightly`; specs regenerated.

## Verdicts

- Driver assertion fails (entry disabled, dialog missing, no confirmation) → `failed` with the step.
- Readback assertion false → `failed` with the observed menu titles or Inbox items.
- Readback unreachable → harness gap → `inconclusive`, never `passed`.
- Sign-in fixture, readback key or Engine control missing → `skipped` with the reason; non-macOS host → 77 → `blocked`.

## Tests

`qa/desktop/nightly/test_tray_journeys.py` covers the waiting-entry rule, exactly-once delivery, the
feedback client kind, the HTTP readback against a loopback server, the skip reasons and the catalog
registration. `test_nightly.py` keeps validating every journey's shape.

## Part plan

One part. Prerequisite outside this issue: the hosted nightly does not export the `QA_SIGNIN_*` sign-in
fixture yet, so every signed-in Desktop journey (existing and these two) reports `skipped` there.
