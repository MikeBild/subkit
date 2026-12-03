# desktop-http-feedback-stale-offline-timestamp-uses-server-time

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Use server capture time for a Desktop report older than the offline retention window  
**Who:** Desktop feedback author  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use server capture time for a Desktop report older than the offline retention window  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-desktop-http-feedback-contract-b`

**Then (acceptance criteria):**

1. An offline report older than 30 days is stored with server capture time

Harness: [`qa/exploratory/desktop-http-feedback-contract-b/journey.mjs`](../../../qa/exploratory/desktop-http-feedback-contract-b/journey.mjs)
