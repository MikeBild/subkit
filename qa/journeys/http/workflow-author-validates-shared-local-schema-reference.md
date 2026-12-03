# workflow-author-validates-shared-local-schema-reference

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Zwei Datensätze gegen dieselbe lokale Schemadefinition prüfen  
**Who:** Workflow author  
**Given:** Signed Engine v12.1.6 on Managed Cloud Linux, isolated synthetic data and independent authenticated readback.  
**When:** Validate qualifying and nonqualifying objects using the same local schema reference, then reopen the persisted step output.  
**Read back through:** HTTP draft workflow and independent execution readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The qualifying record is valid. The nonqualifying one is invalid at /units under minimum.

Harness: [`qa/files-results/workflow-data.py`](../../../qa/files-results/workflow-data.py)
