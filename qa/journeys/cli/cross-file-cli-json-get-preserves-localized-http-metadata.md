# cross-file-cli-json-get-preserves-localized-http-metadata

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Edit localized file metadata over HTTP and reopen the exact filename, description and category in CLI JSON.  
**Who:** File operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Edit localized file metadata over HTTP and reopen the exact filename, description and category in CLI JSON.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-file-cli-http-b`

**Then (acceptance criteria):**

1. The signed CLI JSON metadata reader exposes exact Unicode values saved over independent HTTP.

Harness: [`qa/exploratory/cross-file-cli-http-b/journey.mjs`](../../../qa/exploratory/cross-file-cli-http-b/journey.mjs)
