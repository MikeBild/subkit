# clipper-http-proposal-freshens-after-source-edit

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Refresh a stale proposal against the current captured item version  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Refresh a stale proposal against the current captured item version  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-proposal-revision-b`

**Then (acceptance criteria):**

1. After editing a cited clip, a reviewer sees a stale proposal and can save a new draft with the current source version.

Harness: [`qa/exploratory/clipper-desktop-http-proposal-revision-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-proposal-revision-b/journey.mjs)
