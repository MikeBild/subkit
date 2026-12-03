# desktop-http-independent-note-edits-do-not-conflict

Desktop journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Save concurrent edits to two different quick notes and independently reopen both results.  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Save concurrent edits to two different quick notes and independently reopen both results.  
**Read back through:** Desktop HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-inbox-b`

**Then (acceptance criteria):**

1. Optimistic versions are per note: edits to different notes from two identities succeed concurrently without mixing their working copies.

Harness: [`qa/exploratory/clipper-desktop-http-inbox-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-inbox-b/journey.mjs)
