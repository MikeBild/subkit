# http-setup-invalid-environment-rejects-whole-update

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A setup update with an unsupported environment is rejected and does not save the accompanying valid first-job text.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Update one setup field through HTTP and verify saved state through a separate session credential.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-setup-validation-ceilings`

**Then (acceptance criteria):**

1. A setup update with an unsupported environment is rejected and does not save the accompanying valid first-job text.

Harness: [`qa/exploratory/http-setup-validation-ceilings/journey.mjs`](../../../qa/exploratory/http-setup-validation-ceilings/journey.mjs)
