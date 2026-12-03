# cross-cli-schedule-default-zone-is-utc-despite-client-timezone

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Create a CLI schedule without a timezone from a process in a different zone and verify the documented UTC default.  
**Who:** Schedule operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Create a CLI schedule without a timezone from a process in a different zone and verify the documented UTC default.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-cli-http-schedules-b`

**Then (acceptance criteria):**

1. Without a timezone argument the CLI schedule uses UTC, even when its process has a different local zone.

Harness: [`qa/exploratory/cross-cli-http-schedules-b/journey.mjs`](../../../qa/exploratory/cross-cli-http-schedules-b/journey.mjs)
