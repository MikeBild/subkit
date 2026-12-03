# http-setup-monthly-limit-max-preserves-existing-cap

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Setup accepts USD 1,000,000 and rejects an amount above it without changing the existing cap.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Update one setup field through HTTP and verify saved state through a separate session credential.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-setup-validation-ceilings`

**Then (acceptance criteria):**

1. Setup accepts USD 1,000,000 and rejects an amount above it without changing the existing cap.

Harness: [`qa/exploratory/http-setup-validation-ceilings/journey.mjs`](../../../qa/exploratory/http-setup-validation-ceilings/journey.mjs)
