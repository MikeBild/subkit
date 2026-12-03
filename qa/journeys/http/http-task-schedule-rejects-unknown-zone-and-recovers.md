# http-task-schedule-rejects-unknown-zone-and-recovers

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject an unknown timezone, then accept a valid fractional-hour timezone on corrected task creation.  
**Who:** Task operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Reject an unknown timezone, then accept a valid fractional-hour timezone on corrected task creation.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-task-catalog-b`

**Then (acceptance criteria):**

1. An unsupported timezone is rejected with timezone_invalid and cannot create a task. Correcting it to Asia/Kathmandu preserves the chosen cron and zone.

Harness: [`qa/exploratory/engine-http-task-catalog-b/journey.mjs`](../../../qa/exploratory/engine-http-task-catalog-b/journey.mjs)
