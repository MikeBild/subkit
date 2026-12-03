# http-setup-zero-monthly-spend-clears-workspace-limit

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A zero monthly limit in setup clears the prior USD limit and restores unlimited workspace state.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Update one setup field through HTTP and verify saved state through a separate session credential.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-working-days-and-spend-reset`

**Then (acceptance criteria):**

1. A zero monthly limit in setup clears the prior USD limit and restores unlimited workspace state.

Harness: [`qa/exploratory/http-working-days-and-spend-reset/journey.mjs`](../../../qa/exploratory/http-working-days-and-spend-reset/journey.mjs)
