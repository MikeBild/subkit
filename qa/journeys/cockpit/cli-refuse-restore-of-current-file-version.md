# cli-refuse-restore-of-current-file-version

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Refuse to restore current file content without appending history  
**Who:** File curator  
**Given:** Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.  
**When:** Restore the current version by CLI, read history and bytes as a separate member, then restore an earlier version as the positive control.  
**Read back through:** Signed Linux CLI, independent HTTP member readback and Cockpit version history  
**Status:** automated · suite `launcher-qa14525-cockpit`

**Then (acceptance criteria):**

1. The current file version returns HTTP 409 current_version without changing history; restoring an earlier version succeeds and appends a version with its original bytes.

Harness: [`qa/cockpit/qa14525/journey.mjs`](../../../qa/cockpit/qa14525/journey.mjs)
