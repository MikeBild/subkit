# chat-composer-recovers-pending-file-after-engine-restart

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Claim a pending chat attachment after an Engine restart  
**Who:** Workspace member  
**Given:** Signed v12.1.6 Engine in Managed Cloud, synthetic workspace and independent HTTP credential.  
**When:** Claim a pending chat attachment after an Engine restart.  
**Read back through:** Documented HTTP API  
**Status:** automated · suite `launcher-qa14503-chat-composer`

**Then (acceptance criteria):**

1. A still-valid staged attachment retains its pending ID, file ID and expiry after a real restart. The member can claim it and read the exact bytes.

Harness: [`qa/chat-composer/qa14503/journey.mjs`](../../../qa/chat-composer/qa14503/journey.mjs)
