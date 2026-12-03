# files-cursor-walks-inventory-with-stable-total

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Traverse separate newest-first pages and verify that the total stays stable and every file appears once.  
**Who:** Intake curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the full inventory and independently traverse one-row cursor pages.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** automated · suite `launcher-file-inventory-readback`

**Then (acceptance criteria):**

1. Newest-first cursor pages return each uploaded file once and keep the overall total constant.

Harness: [`qa/exploratory/file-inventory-readback/journey.mjs`](../../../qa/exploratory/file-inventory-readback/journey.mjs)
