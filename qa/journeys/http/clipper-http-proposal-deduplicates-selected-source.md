# clipper-http-proposal-deduplicates-selected-source

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Deduplicate selected clips in a proposal  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Select one clip twice and another once, then reopen the proposal as a second member.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-proposal-revision-b`

**Then (acceptance criteria):**

1. Exactly two distinct IDs appear in canonical ID order, each paired with its own original source URL.

Harness: [`qa/exploratory/clipper-desktop-http-proposal-revision-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-proposal-revision-b/journey.mjs)
