# clipper-http-meaningful-query-parameter-keeps-distinct-source-articles

Web Clipper journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Collect two distinct articles whose address differs by a meaningful query value and verify both remain separately attributable.  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Collect two distinct articles whose address differs by a meaningful query value and verify both remain separately attributable.  
**Read back through:** Clipper HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-source-b`

**Then (acceptance criteria):**

1. Meaningful query values distinguish otherwise identical addresses, leaving both articles separately attributable.

Harness: [`qa/exploratory/clipper-desktop-http-source-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-source-b/journey.mjs)
