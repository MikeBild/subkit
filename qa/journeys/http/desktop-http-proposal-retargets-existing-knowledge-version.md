# desktop-http-proposal-retargets-existing-knowledge-version

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Retarget a draft from new knowledge to a versioned existing bundle without changing it  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Retarget a draft from new knowledge to a versioned existing bundle without changing it  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-proposal-revision-b`

**Then (acceptance criteria):**

1. Retargeting a desktop proposal to an existing knowledge bundle retains that version and does not modify its content.

Harness: [`qa/exploratory/clipper-desktop-http-proposal-revision-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-proposal-revision-b/journey.mjs)
