# chat-web-watcher-hymer-listings-scheduled-in-three-turns

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Turn a daily used Hymer ML-T listing search near Berlin into a saved, scheduled watcher that mails each new hit once  
**Who:** Workflow author  
**Given:** Fresh SubKit signed in to the Cockpit, an Anthropic AI connection that offers web search and a Gmail connector backed by a synthetic mailbox.  
**When:** Ask the chat: "Daily at 08:00: Find newly listed used Hymer ML-T 570/580 vehicles at dealers within 150 km of Berlin, with a score of at least 90, and email me the links." Answer at most two follow-up turns and confirm the final-run card.  
**Read back through:** Cockpit chat and independent HTTP readback  
**Status:** automated, known to fail · suite `launcher-qa14516-web-watcher` · Product defect on main: the chat cannot save the built-in solution web-watcher-to-email that SubKit's guidance tells it to start from. edit_workflow_patch refuses the solution's own steps with workflow_cycle_detected "search → search (via jsonata_bare)": the cycle check (apps/engine/src/workflows/core/dag.ts, BARE_PATH_RE) reads the words "matches the search." in the web_search step's instructions as a reference of the step search to itself, and the patch gate counts that self-loop while the save validator (cycleIssues) ignores it. No workflow is saved or scheduled.

**Then (acceptance criteria):**

1. The saved workflow has a schedule trigger at 08:00 and is reached in at most 3 user turns
2. The definition keeps only hits with a score of at least 90 and keys notify_once on the listing URL
3. A second run with the same listings sends no mail

Harness: [`qa/cockpit/qa14516-web-watcher/journey.mjs`](../../../qa/cockpit/qa14516-web-watcher/journey.mjs)
