# cross-cli-schedule-explicit-environment-update-keeps-input-and-cadence

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Change only a schedule environment through the CLI and re-read its unchanged cadence, pause marker and input over HTTP.  
**Who:** Schedule operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Change only a schedule environment through the CLI and re-read its unchanged cadence, pause marker and input over HTTP.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-cli-http-schedules-b`

**Then (acceptance criteria):**

1. An environment-only CLI update changes dev to prod and leaves the existing cron, timezone, input and pause state unchanged.

Harness: [`qa/exploratory/cross-cli-http-schedules-b/journey.mjs`](../../../qa/exploratory/cross-cli-http-schedules-b/journey.mjs)
