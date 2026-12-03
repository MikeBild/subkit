# desktop-http-proposal-rejects-parallel-stale-revision

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep the winning review revision when two editors save concurrently  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Keep the winning review revision when two editors save concurrently  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-proposal-revision-b`

**Then (acceptance criteria):**

1. Two saves based on the same Desktop proposal revision produce exactly one persisted winner and one conflict.

Harness: [`qa/exploratory/clipper-desktop-http-proposal-revision-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-proposal-revision-b/journey.mjs)
