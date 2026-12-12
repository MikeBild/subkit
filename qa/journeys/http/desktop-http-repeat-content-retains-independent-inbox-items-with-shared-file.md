# desktop-http-repeat-content-retains-independent-inbox-items-with-shared-file

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recollect an identical document after discarding its earlier collection  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Retry a file request, repeat the open collection, discard it and collect the same document again with a fresh request ID.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-collection-identity-b`

**Then (acceptance criteria):**

1. The retry preserves the version, the open duplicate adds evidence, and recollection creates a separate item with its own title referencing the same stored bytes.

Harness: [`qa/exploratory/clipper-desktop-http-collection-identity-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-collection-identity-b/journey.mjs)
