# files-deleted-content-inaccessible

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Retire an unlinked file so it is no longer downloadable  
**Who:** Authenticated workspace operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Force-delete one synthetic upload and inspect the documented list and direct readbacks.  
**Read back through:** Released Linux CLI and file HTTP API  
**Status:** automated · suite `cli-files-lifecycle`

**Then (acceptance criteria):**

1. The old ID rejects content retrieval and the CLI creates no output file.

Harness: [`qa/cli/files-lifecycle.py`](../../../qa/cli/files-lifecycle.py)
