# chat-composer-reopen-files-in-newest-first-order

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** See the pending files in newest-first order after reopening the composer  
**Who:** Workspace member  
**Given:** Signed v12.1.6 Engine in Managed Cloud, synthetic workspace and independent HTTP credential.  
**When:** Reopen the composer and see the pending files in newest-first order.  
**Read back through:** Documented HTTP API  
**Status:** automated · suite `launcher-qa14503-chat-composer`

**Then (acceptance criteria):**

1. After staging three files at different times, a fresh reader sees exactly those pending IDs in reverse staging order. A new fourth file appears first without reordering the previous three.

Harness: [`qa/chat-composer/qa14503/journey.mjs`](../../../qa/chat-composer/qa14503/journey.mjs)
