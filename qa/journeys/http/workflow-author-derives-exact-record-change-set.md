# workflow-author-derives-exact-record-change-set

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Exakten Änderungsbestand aus zwei Inventaren ableiten  
**Who:** Workflow author  
**Given:** Signed Engine v12.1.6 on Managed Cloud Linux, isolated synthetic data and independent authenticated readback.  
**When:** Reconcile two inventories by unique record ID and reopen the persisted change set.  
**Read back through:** HTTP draft workflow and independent execution readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A is unchanged despite property order. D is added, C removed and B updated with its previous and current values.

Harness: [`qa/files-results/workflow-data.py`](../../../qa/files-results/workflow-data.py)
