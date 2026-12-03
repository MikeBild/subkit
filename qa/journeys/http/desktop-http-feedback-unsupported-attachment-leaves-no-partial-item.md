# desktop-http-feedback-unsupported-attachment-leaves-no-partial-item

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject a mixed attachment submission with an unsupported file without creating a report  
**Who:** Desktop feedback author  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Reject a mixed attachment submission with an unsupported file without creating a report  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-desktop-http-feedback-contract-b`

**Then (acceptance criteria):**

1. Mixing a valid file and an unsupported one refuses the whole report without persisting either file

Harness: [`qa/exploratory/desktop-http-feedback-contract-b/journey.mjs`](../../../qa/exploratory/desktop-http-feedback-contract-b/journey.mjs)
