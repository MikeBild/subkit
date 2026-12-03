# cross-cli-schedule-resume-clears-pause-without-replacing-identity

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Resume a paused schedule from the CLI and independently verify that its identifier and configuration are unchanged.  
**Who:** Schedule operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Resume a paused schedule from the CLI and independently verify that its identifier and configuration are unchanged.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-cli-http-schedules-b`

**Then (acceptance criteria):**

1. The CLI resumes the existing paused schedule without replacing its identifier or changing its future schedule definition.

Harness: [`qa/exploratory/cross-cli-http-schedules-b/journey.mjs`](../../../qa/exploratory/cross-cli-http-schedules-b/journey.mjs)
