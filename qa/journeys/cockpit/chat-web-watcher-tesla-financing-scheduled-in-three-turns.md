# chat-web-watcher-tesla-financing-scheduled-in-three-turns

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Turn a daily Tesla 0% financing question into a saved, scheduled watcher without supplying contracts  
**Who:** Workflow author  
**Given:** Fresh SubKit signed in to the Cockpit, an OpenAI AI connection that offers web search and a Gmail connector backed by a synthetic mailbox.  
**When:** Ask the chat: "Daily at 09:00: Does Tesla Germany offer 0% financing on a new Model Y? If so, email me at watcher@example.com." Answer at most two follow-up turns and confirm the final-run card.  
**Read back through:** Cockpit chat and independent HTTP readback  
**Status:** automated, known to fail · suite `launcher-qa14516-web-watcher` · [#1793](https://github.com/MikeBild/subkit/issues/1793) · Product defect on main: the final-run card of the built-in solution web-watcher-to-email cannot be confirmed. The chat builds and checks the workflow and its trial run succeeds, but "Save and run now" stays disabled: the solution's mail step send_mail takes its request from an earlier step and declares no report_delivery, so the effect manifest (apps/engine/src/workflows/core/effect-manifest.ts) reports dynamic_request and the review does not offer repeated runs. Harness limit: the synthetic Gmail mailbox on 127.0.0.1 is not recognized as Gmail, so the card would stay disabled here even with report_delivery declared. No workflow is activated or scheduled.

**Then (acceptance criteria):**

1. The saved workflow has a schedule trigger at 09:00 and is reached in at most 3 user turns
2. The definition combines web_search, a filter transform, notify_once and the Gmail send as commit_after, with empty_result_ok true
3. The chat asks for no endpoint or response contract of the AI or Gmail connector

Harness: [`qa/cockpit/qa14516-web-watcher/journey.mjs`](../../../qa/cockpit/qa14516-web-watcher/journey.mjs)
