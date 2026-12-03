# desktop-http-malformed-utf8-retry-leaves-one-note

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject undecodable plain text, then collect the corrected UTF-8 file exactly once.  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Reject undecodable plain text, then collect the corrected UTF-8 file exactly once.  
**Read back through:** Desktop HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-collection-b`

**Then (acceptance criteria):**

1. Undecodable plain text returns 422 content_type_mismatch without creating a file or an inbox item, and a corrected retry creates one of each.

Harness: [`qa/exploratory/clipper-desktop-http-collection-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-collection-b/journey.mjs)
