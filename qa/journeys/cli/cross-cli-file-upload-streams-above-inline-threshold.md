# cross-cli-file-upload-streams-above-inline-threshold

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Upload a file just above the inline threshold with the signed CLI and verify the whole payload over HTTP  
**Who:** File catalog operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Upload a file just above the inline threshold with the signed CLI and verify the whole payload over HTTP  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-cli-file-catalog-b`

**Then (acceptance criteria):**

1. The CLI streams a file one byte above the inline threshold and HTTP returns the complete payload

Harness: [`qa/exploratory/cross-cli-file-catalog-b/journey.mjs`](../../../qa/exploratory/cross-cli-file-catalog-b/journey.mjs)
