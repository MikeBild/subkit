# chat-web-watcher-hymer-listings-scheduled-in-three-turns

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Turn a daily used Hymer ML-T listing search near Berlin into a saved, scheduled watcher that mails each new hit once  
**Who:** Workflow author  
**Given:** Fresh SubKit signed in to the Cockpit, an Anthropic AI connection that offers web search and a Gmail connector backed by a synthetic mailbox.  
**When:** Ask the chat: "Daily at 08:00: Find newly listed used Hymer ML-T 570/580 vehicles at dealers within 150 km of Berlin, with a score of at least 90, and email me the links." Answer at most two follow-up turns and confirm the final-run card.  
**Read back through:** Cockpit chat and independent HTTP readback  
**Status:** automated, known to fail · suite `launcher-qa14516-web-watcher` · [#1793](https://github.com/MikeBild/subkit/issues/1793) · Product defect on main: the chat cannot preview the built-in solution web-watcher-to-email while the recipient is still open. The prompt names no recipient and SubKit's guidance tells the chat to preview first and ask afterwards, but the solution reads the recipient in its settings transform, so the input stays required and dry_run_workflow answers input_schema_violation "must have required property 'recipient'". The turn ends without a final-run card, and no workflow is saved or scheduled.

**Then (acceptance criteria):**

1. The saved workflow has a schedule trigger at 08:00 and is reached in at most 3 user turns
2. The definition keeps only hits with a score of at least 90 and keys notify_once on the listing URL
3. A second run with the same listings sends no mail

Harness: [`qa/cockpit/qa14516-web-watcher/journey.mjs`](../../../qa/cockpit/qa14516-web-watcher/journey.mjs)
