# cross-file-cli-mime-override-reopens-on-http

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Upload a neutral file extension with an explicit MIME type and verify persisted HTTP metadata.  
**Who:** File operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Upload a neutral file extension with an explicit MIME type and verify persisted HTTP metadata.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-file-cli-http-b`

**Then (acceptance criteria):**

1. A CLI MIME override beats the neutral suffix and is visible to a separate HTTP reader together with the original file bytes.

Harness: [`qa/exploratory/cross-file-cli-http-b/journey.mjs`](../../../qa/exploratory/cross-file-cli-http-b/journey.mjs)
