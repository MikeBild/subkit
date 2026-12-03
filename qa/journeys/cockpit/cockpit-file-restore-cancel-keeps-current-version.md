# cockpit-file-restore-cancel-keeps-current-version

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Cancel a restore without changing the current file or its history  
**Who:** Workspace file curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Replace a file, open the historical version, open its restore confirmation and cancel.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-file-restore-released-guide`

**Then (acceptance criteria):**

1. Closing the restore confirmation without approving it sends no restore request and leaves bytes and revisions unchanged.

Harness: [`qa/exploratory/cockpit-file-restore-released-guide/journey.mjs`](../../../qa/exploratory/cockpit-file-restore-released-guide/journey.mjs)
