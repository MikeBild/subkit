# cross-file-cli-stdout-stream-preserves-binary-bytes

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Pipe the signed CLI download to stdout and compare the raw bytes with an independent HTTP download.  
**Who:** File operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Pipe the signed CLI download to stdout and compare the raw bytes with an independent HTTP download.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-file-cli-http-b`

**Then (acceptance criteria):**

1. Downloading to stdout emits only the original bytes, independently returned by the Engine HTTP download.

Harness: [`qa/exploratory/cross-file-cli-http-b/journey.mjs`](../../../qa/exploratory/cross-file-cli-http-b/journey.mjs)
