# appointment-rebook-dst-gap

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Correct a nonexistent local appointment time  
**Who:** Financial auditor and appointment operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Enter 02:30 Chicago time on the day of the spring DST change, first without a resolution, then choose the later point in time and check the recipient view in New York.  
**Read back through:** Approved workflow and independent read-back of the result  
**Status:** automated · suite `business-data-appointment-dst-gap`

**Then (acceptance criteria):**

1. The nonexistent local time is rejected. The correction yields 03:30 Chicago and 04:30 New York for the same point in time.

Harness: [`qa/business-data/decision-goals.mjs`](../../../qa/business-data/decision-goals.mjs)
