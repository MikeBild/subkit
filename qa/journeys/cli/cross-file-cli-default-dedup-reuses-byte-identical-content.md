# cross-file-cli-default-dedup-reuses-byte-identical-content

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Upload identical bytes from different local filenames and verify the documented default checksum reuse.  
**Who:** File operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Upload identical bytes from different local filenames and verify the documented default checksum reuse.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-file-cli-http-b`

**Then (acceptance criteria):**

1. With the default checksum deduplication, a local rename alone does not create another remote file.

Harness: [`qa/exploratory/cross-file-cli-http-b/journey.mjs`](../../../qa/exploratory/cross-file-cli-http-b/journey.mjs)
