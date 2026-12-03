# files-list-limit-boundary-rejects-over-maximum

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Accept the maximum page limit and reject a limit over the maximum without altering stored records.  
**Who:** Intake curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Request lists with limits 100 and 101, then reread the valid response with the independent identity.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** automated · suite `launcher-file-list-controls`

**Then (acceptance criteria):**

1. A limit of 100 is accepted. A limit of 101 returns 400 bad_request and a separate reader sees the same inventory.

Harness: [`qa/exploratory/file-list-controls/journey.mjs`](../../../qa/exploratory/file-list-controls/journey.mjs)
