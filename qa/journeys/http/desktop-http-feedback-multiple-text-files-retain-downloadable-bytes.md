# desktop-http-feedback-multiple-text-files-retain-downloadable-bytes

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Preserve distinct valid text and JSON attachment bytes with the report  
**Who:** Desktop feedback author  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Preserve distinct valid text and JSON attachment bytes with the report  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-desktop-http-feedback-contract-b`

**Then (acceptance criteria):**

1. Two permitted text attachments stay distinct and their original bytes reopen through Files

Harness: [`qa/exploratory/desktop-http-feedback-contract-b/journey.mjs`](../../../qa/exploratory/desktop-http-feedback-contract-b/journey.mjs)
