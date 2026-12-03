# http-workflow-clear-description-preserves-category

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Explicitly clearing a workflow description returns null and preserves category, name and active version.  
**Who:** Workflow operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Update workflow metadata and verify the resulting detail and filtered catalog through a separate identity.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-workflow-clearing`

**Then (acceptance criteria):**

1. Explicitly clearing a workflow description returns null and preserves category, name and active version.

Harness: [`qa/exploratory/http-workflow-clearing/journey.mjs`](../../../qa/exploratory/http-workflow-clearing/journey.mjs)
