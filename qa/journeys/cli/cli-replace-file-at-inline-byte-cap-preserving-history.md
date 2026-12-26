# cli-replace-file-at-inline-byte-cap-preserving-history

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Replace a file at the exact inline byte cap and retain its earlier content  
**Who:** File curator  
**Given:** Signed v12.1.6 Linux CLI and Engine with isolated signed Compose services and synthetic data.  
**When:** Replace a stored file by CLI with exactly 5 MiB of synthetic bytes. Reopen current and historical content over HTTP under the same file ID.  
**Read back through:** Signed Linux CLI and separate authenticated HTTP readback  
**Status:** automated · suite `launcher-qa14486-cli`

**Then (acceptance criteria):**

1. Replacing a file with exactly 5 MiB succeeds on its original ID. The current bytes match the replacement and the earlier version still returns the original bytes.

Harness: [`qa/cli/qa14486/cases.mjs`](../../../qa/cli/qa14486/cases.mjs)
