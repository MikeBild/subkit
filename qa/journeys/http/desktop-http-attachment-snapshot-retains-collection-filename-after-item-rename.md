# desktop-http-attachment-snapshot-retains-collection-filename-after-item-rename

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Renaming a file-backed inbox title preserves the original attachment filename in the immutable snapshot.  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Renaming a file-backed inbox title preserves the original attachment filename in the immutable snapshot.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-collection-identity-b`

**Then (acceptance criteria):**

1. Renaming an attachment item leaves the saved filename and original snapshot unchanged.

Harness: [`qa/exploratory/clipper-desktop-http-collection-identity-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-collection-identity-b/journey.mjs)
