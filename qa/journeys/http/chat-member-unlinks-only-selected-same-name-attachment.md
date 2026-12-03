# chat-member-unlinks-only-selected-same-name-attachment

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Einen von zwei gleichnamigen Anhängen gezielt aus dem Chat lösen  
**Who:** Workspace member  
**Given:** Signed v12.1.6 Engine in Managed Cloud, synthetic workspace and independent HTTP credential.  
**When:** Einen von zwei gleichnamigen Anhängen gezielt aus dem Chat lösen  
**Read back through:** Documented HTTP API  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Unlinking the selected attachment slug removes exactly that relationship. Its stored file remains readable, and the same-name sibling retains its separate link and bytes.

Harness: [`qa/chat-package23/r4.mjs`](../../../qa/chat-package23/r4.mjs)
