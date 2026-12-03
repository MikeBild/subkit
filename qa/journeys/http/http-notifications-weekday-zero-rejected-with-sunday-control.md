# http-notifications-weekday-zero-rejected-with-sunday-control

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Working-day numbering uses ISO weekdays. Zero is rejected and Sunday is saved as seven.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Update one setup field through HTTP and verify saved state through a separate session credential.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-approver-and-weekday-validation`

**Then (acceptance criteria):**

1. Working-day numbering uses ISO weekdays. Zero is rejected and Sunday is saved as seven.

Harness: [`qa/exploratory/http-approver-and-weekday-validation/journey.mjs`](../../../qa/exploratory/http-approver-and-weekday-validation/journey.mjs)
