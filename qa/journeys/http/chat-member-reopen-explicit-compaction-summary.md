# chat-member-reopen-explicit-compaction-summary

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Eine explizit verdichtete Unterhaltung mit Zusammenfassung wieder öffnen  
**Who:** Workspace member  
**Given:** Signed v12.1.6 Engine in Managed Cloud, synthetic workspace and independent HTTP credential.  
**When:** Eine explizit verdichtete Unterhaltung mit Zusammenfassung wieder öffnen  
**Read back through:** Documented HTTP API  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Compacting a conversation with keep_last set to one reports a positive collapse count. A separate read of the same conversation exposes the exact returned summary and retains the latest exchange in its transcript. A new turn still persists in that conversation.

Harness: [`qa/chat-package23/r3.mjs`](../../../qa/chat-package23/r3.mjs)
