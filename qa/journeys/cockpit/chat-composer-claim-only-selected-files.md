# chat-composer-claim-only-selected-files

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Take only the wanted files into the conversation  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Take over two of three provided files in the documented way and open the conversation fresh.  
**Read back through:** Cockpit and public HTTP readback  
**Status:** automated · suite `launcher-qa14505-cockpit`

**Then (acceptance criteria):**

1. Exactly the selected files move to the conversation; the third stays in the composer.

Harness: [`qa/cockpit/qa14505/journey.mjs`](../../../qa/cockpit/qa14505/journey.mjs)
