# cross-file-cli-scanner-verdict-report-matches-http

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read the scanner verdict breakdown in CLI text and independently reconcile its counters with HTTP.  
**Who:** File operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the scanner verdict breakdown in CLI text and independently reconcile its counters with HTTP.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-file-cli-http-b`

**Then (acceptance criteria):**

1. The scanner-verdict text report includes exactly the same verdict counts as HTTP and does not present the status section instead.

Harness: [`qa/exploratory/cross-file-cli-http-b/journey.mjs`](../../../qa/exploratory/cross-file-cli-http-b/journey.mjs)
