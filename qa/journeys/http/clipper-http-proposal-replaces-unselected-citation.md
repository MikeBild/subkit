# clipper-http-proposal-replaces-unselected-citation

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Replace exactly one cited clip when review selection changes  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Replace exactly one cited clip when review selection changes  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-proposal-revision-b`

**Then (acceptance criteria):**

1. Revising the selected sources replaces one citation and preserves its still-selected sibling.

Harness: [`qa/exploratory/clipper-desktop-http-proposal-revision-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-proposal-revision-b/journey.mjs)
