# intake-collector-recovers-from-invalid-json-attachment

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Ungültigen JSON-Anhang unter derselben Anfrage-ID korrigieren  
**Who:** Inbox collector  
**Given:** Signed Engine v12.1.6 on Managed Cloud Linux, isolated synthetic data and independent authenticated readback.  
**When:** Submit malformed JSON labelled application/json, inspect the inventory with a second member, then correct the bytes using the same request ID.  
**Read back through:** HTTP with second member readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The malformed upload returns HTTP 422 content_type_mismatch and leaves neither an item nor a file. The corrected request stores exactly one item and the exact valid JSON.

Harness: [`qa/files-results/journey.py`](../../../qa/files-results/journey.py)
