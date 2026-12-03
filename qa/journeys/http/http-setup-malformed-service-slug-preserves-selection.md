# http-setup-malformed-service-slug-preserves-selection

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A malformed service slug is rejected and leaves the saved list intact. Correcting its format allows the new list to save.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Update one setup field through HTTP and verify saved state through a separate session credential.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-setup-text-and-service-format`

**Then (acceptance criteria):**

1. A malformed service slug is rejected and leaves the saved list intact. Correcting its format allows the new list to save.

Harness: [`qa/exploratory/http-setup-text-and-service-format/journey.mjs`](../../../qa/exploratory/http-setup-text-and-service-format/journey.mjs)
