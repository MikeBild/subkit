# files-delete-removes-version-history

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** After a file is deleted, its version history returns not_found, while the history of an unrelated file remains accessible.  
**Who:** Intake curator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Delete a versioned file and reopen the histories of the deleted file and its sibling.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** automated · suite `launcher-file-history-operations`

**Then (acceptance criteria):**

1. Deleting one versioned file removes its history. A separate reader still sees the unrelated file history.

Harness: [`qa/exploratory/file-history-operations/journey.mjs`](../../../qa/exploratory/file-history-operations/journey.mjs)
