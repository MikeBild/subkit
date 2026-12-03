# http-setup-notes-preference-survives-credential-change

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The same account reads its saved learning preference through a different credential after turning it off and on.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Update one setup field through HTTP and verify saved state through a separate session credential.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-setup-concurrency-and-notes`

**Then (acceptance criteria):**

1. The same account reads its saved learning preference through a different credential after turning it off and on.

Harness: [`qa/exploratory/http-setup-concurrency-and-notes/journey.mjs`](../../../qa/exploratory/http-setup-concurrency-and-notes/journey.mjs)
