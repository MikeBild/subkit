# files-offset-pages-alphabetical

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Page through file inventory in filename order using offsets.  
**Who:** Intake curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Fetch single-row offsets while sorting files by filename.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** automated · suite `launcher-file-list-controls`

**Then (acceptance criteria):**

1. Each offset in the alphabetical list selects a different file and keeps the total constant.

Harness: [`qa/exploratory/file-list-controls/journey.mjs`](../../../qa/exploratory/file-list-controls/journey.mjs)
