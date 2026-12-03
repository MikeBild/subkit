# cross-file-cli-missing-download-keeps-stdout-clean-and-recovers

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Request a missing file on stdout, observe the HTTP refusal and retry a valid file without contaminating the binary stream.  
**Who:** File operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Request a missing file on stdout, observe the HTTP refusal and retry a valid file without contaminating the binary stream.  
**Read back through:** CLI and Engine HTTP  
**Status:** automated · suite `launcher-cross-file-cli-http-b`

**Then (acceptance criteria):**

1. A missing file produces a not-found refusal and no stdout bytes, without affecting a subsequent valid binary download.

Harness: [`qa/exploratory/cross-file-cli-http-b/journey.mjs`](../../../qa/exploratory/cross-file-cli-http-b/journey.mjs)
