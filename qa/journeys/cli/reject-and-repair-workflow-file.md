# reject-and-repair-workflow-file

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover from an invalid workflow file update while retaining the last saved version  
**Who:** Workflow maintainer  
**Given:** Isolated destination and deliberately invalid transform type; no external writes.  
**When:** Reject a numeric transform expression during validation and update, then save a repaired expression  
**Read back through:** Released workflow CLI and public HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Reject invalid file before changing saved state; a repaired definition creates a new readable version.

Harness: [`qa/exploratory/workflow-portability.py`](../../../qa/exploratory/workflow-portability.py)
