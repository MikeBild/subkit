# desktop-http-feedback-max-length-rejects-oversized-text-and-recovers

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Refuse a report at one character over the documented limit and accept correction  
**Who:** Desktop feedback author  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Refuse a report at one character over the documented limit and accept correction  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-desktop-http-feedback-contract-b`

**Then (acceptance criteria):**

1. Reject a 5001-character report without filing it, then store exactly 5000 characters when corrected

Harness: [`qa/exploratory/desktop-http-feedback-contract-b/journey.mjs`](../../../qa/exploratory/desktop-http-feedback-contract-b/journey.mjs)
