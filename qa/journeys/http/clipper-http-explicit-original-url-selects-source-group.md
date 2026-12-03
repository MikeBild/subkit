# clipper-http-explicit-original-url-selects-source-group

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Verify a submitted original address controls the stored source snapshot and group, not a separate working address.  
**Who:** Inbox operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Verify a submitted original address controls the stored source snapshot and group, not a separate working address.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-attachment-filters-b`

**Then (acceptance criteria):**

1. An explicit original source URL determines the reopened snapshot and source group even when the working address points to a different host.

Harness: [`qa/exploratory/clipper-desktop-http-attachment-filters-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-attachment-filters-b/journey.mjs)
