# desktop-http-attachment-note-clears-without-unlinking-original-file

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Clear an annotation on a file-backed item without changing the attachment identity or bytes.  
**Who:** Inbox operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Clear an annotation on a file-backed item without changing the attachment identity or bytes.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-attachment-filters-b`

**Then (acceptance criteria):**

1. An empty note removes the annotation without changing the attached bytes or attachment identity.

Harness: [`qa/exploratory/clipper-desktop-http-attachment-filters-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-attachment-filters-b/journey.mjs)
