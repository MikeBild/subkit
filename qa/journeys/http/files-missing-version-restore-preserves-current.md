# files-missing-version-restore-preserves-current

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject restoring a missing version, retain the current version, and allow restoration of a known historical version.  
**Who:** Intake curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Attempt to restore a missing version, then restore the first known version.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** automated · suite `launcher-file-history-operations`

**Then (acceptance criteria):**

1. A missing version returns 404 not_found, leaving current bytes and history unchanged. A known earlier version can still be restored.

Harness: [`qa/exploratory/file-history-operations/journey.mjs`](../../../qa/exploratory/file-history-operations/journey.mjs)
