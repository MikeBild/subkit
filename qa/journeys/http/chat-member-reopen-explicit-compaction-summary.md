# chat-member-reopen-explicit-compaction-summary

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopen an explicitly compacted conversation together with its summary  
**Who:** Workspace member  
**Given:** Signed v12.1.6 Engine in Managed Cloud, synthetic workspace and independent HTTP credential.  
**When:** Reopen an explicitly compacted conversation together with its summary.  
**Read back through:** Documented HTTP API  
**Status:** automated · suite `launcher-qa14503-chat-composer`

**Then (acceptance criteria):**

1. Compacting a conversation with keep_last set to one reports a positive collapse count. A separate read of the same conversation exposes the exact returned summary and retains the latest exchange in its transcript. A new turn still persists in that conversation.

Harness: [`qa/chat-composer/qa14503/journey.mjs`](../../../qa/chat-composer/qa14503/journey.mjs)
