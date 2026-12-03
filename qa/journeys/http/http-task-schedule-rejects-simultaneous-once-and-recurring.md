# http-task-schedule-rejects-simultaneous-once-and-recurring

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject two mutually exclusive schedule forms in a single create request and accept a corrected one-time definition.  
**Who:** Task operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Reject two mutually exclusive schedule forms in a single create request and accept a corrected one-time definition.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-task-catalog-b`

**Then (acceptance criteria):**

1. A task with both a cron and a one-time start is rejected. The corrected one-time task has no recurring schedule.

Harness: [`qa/exploratory/engine-http-task-catalog-b/journey.mjs`](../../../qa/exploratory/engine-http-task-catalog-b/journey.mjs)
