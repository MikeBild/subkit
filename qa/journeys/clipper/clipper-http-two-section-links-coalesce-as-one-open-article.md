# clipper-http-two-section-links-coalesce-as-one-open-article

Web Clipper journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Clip two anchors of the same article and verify one open item retains its first source and a second capture.  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Clip two anchors of the same article and verify one open item retains its first source and a second capture.  
**Read back through:** Clipper HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-source-b`

**Then (acceptance criteria):**

1. Clipping two sections of the same article gives one open item retaining the original URL and a follow-up capture.

Harness: [`qa/exploratory/clipper-desktop-http-source-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-source-b/journey.mjs)
