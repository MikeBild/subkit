# cli-concurrent-file-replacements-retain-three-readable-versions

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep both overlapping file replacements and the original readable  
**Who:** File curator  
**Given:** Signed v12.1.6 Linux CLI and Engine with isolated signed Compose services and synthetic data.  
**When:** Replace the same file from two simultaneously started CLI processes, and reopen the current bytes and each numbered version under a separate HTTP identity.  
**Read back through:** Signed Linux CLI and separate authenticated HTTP readback  
**Status:** automated · suite `cli-concurrent-files`

**Then (acceptance criteria):**

1. Two successful concurrent replacements preserve the original and both replacements as separate, readable versions under one file ID.

Harness: [`qa/cli/concurrent-files/run.sh`](../../../qa/cli/concurrent-files/run.sh)
