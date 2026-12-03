# clipper-http-invalid-origin-recovers-with-capture-filter

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Correct an invalid origin filter and reopen only source captures with an independent reader.  
**Who:** Inbox operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Correct an invalid origin filter and reopen only source captures with an independent reader.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-attachment-filters-b`

**Then (acceptance criteria):**

1. An invalid origin is rejected as a bad request and a corrected filter returns the source capture without including a plain note.

Harness: [`qa/exploratory/clipper-desktop-http-attachment-filters-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-attachment-filters-b/journey.mjs)
