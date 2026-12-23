# chat-web-watcher-hymer-listings-scheduled-in-three-turns

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Turn a daily used Hymer ML-T listing search near Berlin into a saved, scheduled watcher that mails each new hit once  
**Who:** Workflow author  
**Given:** Fresh SubKit signed in to the Cockpit, an Anthropic AI connection that offers web search and a Gmail connector backed by a synthetic mailbox.  
**When:** Ask the chat: "Daily at 08:00: Find newly listed used Hymer ML-T 570/580 vehicles at dealers within 150 km of Berlin, with a score of at least 90, and email me the links." Answer at most two follow-up turns and confirm the final-run card.  
**Read back through:** Cockpit chat and independent HTTP readback  
**Status:** spec only, waiting for a harness · Needs a model that offers web search and a contract-faithful Gmail fixture; the recipe, its save validation and the capability gap are covered by product tests (UI-26, #1094)

**Then (acceptance criteria):**

1. The saved workflow has a schedule trigger at 08:00 and is reached in at most 3 user turns
2. The definition keeps only hits with a score of at least 90 and keys notify_once on the listing URL
3. A second run with the same listings sends no mail
