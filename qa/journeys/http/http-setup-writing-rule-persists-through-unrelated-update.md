# http-setup-writing-rule-persists-through-unrelated-update

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Ask before writing starts as the inherited workspace default, documented as on unless the workspace administrator changes it; an explicit choice survives a first-job-only update and can be explicitly disabled.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Update one setup field through HTTP and verify saved state through a separate session credential.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-setup-environment-and-writing-rule`

**Then (acceptance criteria):**

1. Ask before writing starts as the inherited workspace default, documented as on unless the workspace administrator changes it; an explicit choice survives a first-job-only update and can be explicitly disabled.

Harness: [`qa/exploratory/http-setup-environment-and-writing-rule/journey.mjs`](../../../qa/exploratory/http-setup-environment-and-writing-rule/journey.mjs)
