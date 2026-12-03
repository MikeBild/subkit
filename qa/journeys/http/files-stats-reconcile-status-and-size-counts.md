# files-stats-reconcile-status-and-size-counts

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reconcile the file inventory total against the status and size counts after two distinct uploads.  
**Who:** Intake curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Upload two distinct files and compare inventory statistics to the independent list.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** automated · suite `launcher-file-inventory-readback`

**Then (acceptance criteria):**

1. Two distinct uploads increase the stats total by two, and both status and size groups account for every file.

Harness: [`qa/exploratory/file-inventory-readback/journey.mjs`](../../../qa/exploratory/file-inventory-readback/journey.mjs)
