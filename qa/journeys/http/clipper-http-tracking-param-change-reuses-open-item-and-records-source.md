# clipper-http-tracking-param-change-reuses-open-item-and-records-source

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A changed tracking parameter appends source evidence without splitting an open article.  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** A changed tracking parameter appends source evidence without splitting an open article.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-collection-identity-b`

**Then (acceptance criteria):**

1. Switching a tracking tag alone adds the observed source to the original open clip without changing its first source address.

Harness: [`qa/exploratory/clipper-desktop-http-collection-identity-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-collection-identity-b/journey.mjs)
