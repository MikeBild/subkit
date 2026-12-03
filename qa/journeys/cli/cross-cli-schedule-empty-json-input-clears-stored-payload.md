# cross-cli-schedule-empty-json-input-clears-stored-payload

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Pass an explicit empty JSON object to the schedule update command and independently read back a cleared input.  
**Who:** Schedule operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Pass an explicit empty JSON object to the schedule update command and independently read back a cleared input.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-cli-http-schedules-b`

**Then (acceptance criteria):**

1. An explicit empty JSON object clears a previously populated schedule input rather than leaving the old payload in place.

Harness: [`qa/exploratory/cross-cli-http-schedules-b/journey.mjs`](../../../qa/exploratory/cross-cli-http-schedules-b/journey.mjs)
