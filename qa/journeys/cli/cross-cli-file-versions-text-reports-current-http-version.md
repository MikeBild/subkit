# cross-cli-file-versions-text-reports-current-http-version

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Identify the current version in CLI text after an independent HTTP replacement  
**Who:** File catalog operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Identify the current version in CLI text after an independent HTTP replacement  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-cli-file-catalog-b`

**Then (acceptance criteria):**

1. CLI version history clearly marks the current revision written over HTTP

Harness: [`qa/exploratory/cross-cli-file-catalog-b/journey.mjs`](../../../qa/exploratory/cross-cli-file-catalog-b/journey.mjs)
