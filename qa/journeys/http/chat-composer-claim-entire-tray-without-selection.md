# chat-composer-claim-entire-tray-without-selection

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Claim all waiting attachments into one chat without selecting individual files  
**Who:** Workspace member  
**Given:** Signed v12.1.6 Engine in Managed Cloud, synthetic workspace and independent HTTP credential.  
**When:** Claim all waiting attachments into one chat without selecting individual files  
**Read back through:** Documented HTTP API  
**Status:** automated · suite `launcher-qa14494-chat-composer`

**Then (acceptance criteria):**

1. A claim that omits ids links every waiting file to the chosen chat and empties the member's tray while a second untouched chat remains empty.

Harness: [`qa/chat-composer/qa14494/journey.mjs`](../../../qa/chat-composer/qa14494/journey.mjs)
