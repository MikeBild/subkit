# http-workflow-slug-conflict-is-atomic

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An occupied slug returns HTTP 409, leaving both workflow records intact. A free slug can then be saved.  
**Who:** Workflow operator  
**Given:** Synthetic workflows with separate writer and reader identities.  
**When:** Update workflow metadata and verify the resulting detail and filtered catalog through a separate identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An occupied slug returns HTTP 409, leaving both workflow records intact. A free slug can then be saved.

Harness: [`qa/exploratory/http-slug-and-notification-mode/journey.mjs`](../../../qa/exploratory/http-slug-and-notification-mode/journey.mjs)
