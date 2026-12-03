# cross-cli-schedule-text-filter-reports-singular-and-excludes-sibling

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Use the CLI text workflow filter and check that it reports one selected schedule rather than the unfiltered total.  
**Who:** Schedule operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use the CLI text workflow filter and check that it reports one selected schedule rather than the unfiltered total.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-cli-http-schedules-b`

**Then (acceptance criteria):**

1. The CLI workflow filter reports one schedule and excludes other scheduled workflows in the same workspace.

Harness: [`qa/exploratory/cross-cli-http-schedules-b/journey.mjs`](../../../qa/exploratory/cross-cli-http-schedules-b/journey.mjs)
