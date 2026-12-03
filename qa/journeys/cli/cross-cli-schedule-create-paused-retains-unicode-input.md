# cross-cli-schedule-create-paused-retains-unicode-input

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Create a paused schedule with structured Unicode input in the CLI and verify the saved fields over HTTP.  
**Who:** Schedule operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Create a paused schedule with structured Unicode input in the CLI and verify the saved fields over HTTP.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-cli-http-schedules-b`

**Then (acceptance criteria):**

1. Creating a paused workflow through the CLI preserves the input, pause marker, timezone and identity in independent HTTP state.

Harness: [`qa/exploratory/cross-cli-http-schedules-b/journey.mjs`](../../../qa/exploratory/cross-cli-http-schedules-b/journey.mjs)
