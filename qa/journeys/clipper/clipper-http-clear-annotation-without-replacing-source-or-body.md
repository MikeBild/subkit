# clipper-http-clear-annotation-without-replacing-source-or-body

Web Clipper journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Clear a clip annotation and retain the source  
**Who:** Intake operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Clear a working annotation with an explicit empty value and independently read the unchanged article and original snapshot.  
**Read back through:** HTTP (Web Clipper intake)  
**Status:** automated · suite `launcher-clipper-desktop-http-edit-contract`

**Then (acceptance criteria):**

1. An explicit empty note clears only the working annotation and persists an unchanged source snapshot and article body.

Harness: [`qa/exploratory/clipper-desktop-http-edit-contract/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-edit-contract/journey.mjs)
