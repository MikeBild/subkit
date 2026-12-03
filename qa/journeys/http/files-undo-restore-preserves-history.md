# files-undo-restore-preserves-history

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Undo a restore using the version it displaced and verify the current bytes and history.  
**Who:** Intake curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Restore the first file version and undo the restore using the version it displaced.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** automated · suite `launcher-file-replacement-controls`

**Then (acceptance criteria):**

1. Restore the initial bytes and undo that restore using the displaced version. Both restores appear as new versions under the same identity.

Harness: [`qa/exploratory/file-replacement-controls/journey.mjs`](../../../qa/exploratory/file-replacement-controls/journey.mjs)
