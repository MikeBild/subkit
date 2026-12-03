# desktop-http-notes-with-same-title-keep-independent-text

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Collect two addressless notes with the same title but different content and choose the correct one by its own ID.  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Collect two addressless notes with the same title but different content and choose the correct one by its own ID.  
**Read back through:** Desktop HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-source-b`

**Then (acceptance criteria):**

1. Two independently collected addressless notes that share a title retain separate IDs and their own original text.

Harness: [`qa/exploratory/clipper-desktop-http-source-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-source-b/journey.mjs)
