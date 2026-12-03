# chat-composer-claim-entire-tray-without-selection

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Alle wartenden Anhänge ohne Einzelauswahl in einen Chat übernehmen  
**Who:** Workspace member  
**Given:** Signed v12.1.6 Engine in Managed Cloud, synthetic workspace and independent HTTP credential.  
**When:** Alle wartenden Anhänge ohne Einzelauswahl in einen Chat übernehmen  
**Read back through:** Documented HTTP API  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A claim that omits ids links every waiting file to the chosen chat and empties the member's tray while a second untouched chat remains empty.

Harness: [`qa/chat-package23/r2.mjs`](../../../qa/chat-package23/r2.mjs)
