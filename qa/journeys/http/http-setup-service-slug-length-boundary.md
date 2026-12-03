# http-setup-service-slug-length-boundary

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The setup API accepts an 80-character connector slug and rejects an 81-character replacement without changing the selection.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Update one setup field through HTTP and verify saved state through a separate session credential.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-setup-teammate-and-service-length`

**Then (acceptance criteria):**

1. The setup API accepts an 80-character connector slug and rejects an 81-character replacement without changing the selection.

Harness: [`qa/exploratory/http-setup-teammate-and-service-length/journey.mjs`](../../../qa/exploratory/http-setup-teammate-and-service-length/journey.mjs)
