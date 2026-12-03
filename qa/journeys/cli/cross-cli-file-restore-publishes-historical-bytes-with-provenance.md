# cross-cli-file-restore-publishes-historical-bytes-with-provenance

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Restore a previous revision with the CLI and read its provenance and bytes over HTTP  
**Who:** File catalog operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Restore a previous revision with the CLI and read its provenance and bytes over HTTP  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-cli-file-catalog-b`

**Then (acceptance criteria):**

1. Restoring revision one with the CLI makes a fresh current version with the original bytes and restore provenance

Harness: [`qa/exploratory/cross-cli-file-catalog-b/journey.mjs`](../../../qa/exploratory/cross-cli-file-catalog-b/journey.mjs)
