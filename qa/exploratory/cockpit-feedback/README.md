# Cockpit feedback to Inbox journey

This is a prepared remote-only Playwright journey for the released **v12.1.6** Cockpit. It does not run on a developer Mac and it must not be counted until a managed runner has produced `feedback-journey.json`.

## User goals

1. A Member uses the visible **Report a bug** dialog, selects **Bug**, writes a synthetic safe breadcrumb, turns diagnostics **off**, submits, receives the Cockpit confirmation, and obtains the returned feedback and Inbox-item IDs.
2. A different Member starts a fresh Cockpit browser session, uses the Feedback category in Inbox, opens the row matching the exact returned item ID, and observes the same breadcrumb. The runner also reads the public `GET /v1/intake/items/:id` product endpoint with that Reader's short-lived key to verify the item's `feedback` category, `collected` state, exact title and multiline body, author attribution, feedback ID, and whether diagnostics and their attachment were persisted.
3. The author explicitly turns diagnostics **on** for a second harmless report. The suite verifies the released browser request contains both the documented diagnostics object and `subkit-cockpit-diagnostics.json`; it then repeats the independent-reader assertion. A distinct harmless query marker must be absent from the preview, submitted diagnostics and stored body.

The suite never records any API key or bootstrap secret. Its only user content is a generated `FEEDBACK-QA-…` breadcrumb.

## Why these are real product assertions

The released Cockpit has stable controls `feedback-open`, `feedback-message`, `feedback-diagnostics` and `feedback-submit` in
`apps/cockpit/src/features/feedback/feedback-dialog.tsx` at release `v12.1.6`.
The released public guide `apps/engine/src/http/reference/send-feedback.en.md` says feedback is stored in Inbox category `feedback`, that Members with `intake:read` may read it, and that diagnostic reports are optional.
The source builds the opt-in attachment as `subkit-cockpit-diagnostics.json` in
`apps/cockpit/src/features/feedback/model/feedback.ts`.

## Managed-run command

Run only after the shared managed engine fixture has supplied a disposable server:

```sh
QA_BASE="$QA_BASE" QA_RUNTIME="$QA_RUNTIME" SUBKIT_BOOTSTRAP_KEY="$SUBKIT_BOOTSTRAP_KEY" \
CHROMIUM_BIN=/usr/bin/chromium node qa/exploratory/cockpit-feedback/journey.mjs
```

Required runner setup is the same as the existing signed Chromium multi-member journeys: Node 22+, `qa/node_modules/playwright` (or `QA_PLAYWRIGHT_MODULE`), Chromium, and a new disposable engine with its bootstrap key. Do not point it at a shared/customer workspace.

## Evidence emitted after execution

- `$QA_RUNTIME/evidence/feedback-journey.json` — one expected/observed status record per user goal
- `$QA_RUNTIME/evidence/feedback-choice-off.png`, `feedback-choice-on.png` and `feedback-author-confirmed.png`
- `$QA_RUNTIME/evidence/feedback-independent-reader-no-diagnostics.png` and `feedback-independent-reader-diagnostics.png`

A failed selector, response, authorization check or persistence assertion makes the process non-zero and leaves a failed record. The two goals are not a product pass merely because the pages were reachable.
