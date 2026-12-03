# workflow-author-preserves-repeated-query-parameters

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Wiederholte Abfrageparameter samt Unicode bewahren  
**Who:** Workflow author  
**Given:** Signed Engine v12.1.6 on Managed Cloud Linux, isolated synthetic data and independent authenticated readback.  
**When:** Build and parse a URL with ordered duplicate keys, reserved punctuation, Unicode and a blank value, then reopen the persisted step output.  
**Read back through:** HTTP draft workflow and independent execution readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The order, duplicate values, Unicode and blank entry survive the round trip.

Harness: [`qa/files-results/workflow-data.py`](../../../qa/files-results/workflow-data.py)
