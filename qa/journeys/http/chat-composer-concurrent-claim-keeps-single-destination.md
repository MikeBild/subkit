# chat-composer-concurrent-claim-keeps-single-destination

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Assign the same waiting file to only one chat when it is claimed concurrently  
**Who:** Workspace member  
**Given:** A disposable SubKit installation built from the subject under test  
**When:** Assign the same waiting file to only one chat when it is claimed concurrently  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-qa14494-chat-composer` · [#710](https://github.com/MikeBild/subkit/issues/710)

**Then (acceptance criteria):**

1. The same waiting file is assigned to only one chat when it is claimed concurrently.

Harness: [`qa/chat-composer/qa14494/journey.mjs`](../../../qa/chat-composer/qa14494/journey.mjs)
