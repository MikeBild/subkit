# workflow-author-distinguishes-exact-decimal-settlement-threshold

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Benachbarte Dezimalbeträge an der Abrechnungsgrenze unterscheiden  
**Who:** Finance workflow author  
**Given:** Signed Engine v12.1.6 on Managed Cloud Linux, isolated synthetic data and independent authenticated readback.  
**When:** Compare immediately adjacent decimal amounts and an equivalent precision variant to the settlement threshold, then reopen the step output.  
**Read back through:** HTTP draft workflow and independent execution readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The values immediately below, equal to and immediately above the threshold return -1, 0 and 1.

Harness: [`qa/files-results/workflow-data.py`](../../../qa/files-results/workflow-data.py)
