# cross-cli-file-patch-saves-metadata-without-replacing-content

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Update two catalog fields in one CLI command while retaining downloaded bytes  
**Who:** File catalog operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Update two catalog fields in one CLI command while retaining downloaded bytes  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-cli-file-catalog-b`

**Then (acceptance criteria):**

1. A CLI patch saves category and description together without changing file bytes

Harness: [`qa/exploratory/cross-cli-file-catalog-b/journey.mjs`](../../../qa/exploratory/cross-cli-file-catalog-b/journey.mjs)
