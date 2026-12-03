# files-size-sort-is-numeric

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Sort independent file inventory results numerically by byte size, with both direction controls.  
**Who:** Intake curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Upload files of 5, 30 and 200 bytes then sort the inventory in both directions.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** automated · suite `launcher-file-inventory-controls`

**Then (acceptance criteria):**

1. The size sort orders files numerically by byte size and the requested descending direction reverses the ascending order.

Harness: [`qa/exploratory/file-inventory-controls/journey.mjs`](../../../qa/exploratory/file-inventory-controls/journey.mjs)
