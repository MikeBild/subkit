# berlin-booking-cutoff

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Resolve a booking cutoff across the Berlin daylight-saving change  
**Who:** Business operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Save a versioned workflow, approve it in the browser, run it with a fixed business input and read the result and the step back by their IDs.  
**Read back through:** Release Engine and public HTTP readback  
**Status:** automated · suite `business-data-berlin-booking-cutoff`

**Then (acceptance criteria):**

1. The earlier 02:30 (Europe/Berlin) on 27 October 2024 corresponds to 00:30 UTC.

Harness: [`qa/business-data/journeys.mjs`](../../../qa/business-data/journeys.mjs)
