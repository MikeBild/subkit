# cockpit-guide-index-hosting-choice-presents-two-distinct-branches

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** See both hosting choices grouped as one decision and verify they open distinct guides.  
**Who:** Documentation reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** See both hosting choices grouped as one decision and verify they open distinct guides.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-guide-search-path-b`

**Then (acceptance criteria):**

1. The hosting choice groups the browser-hosted and self-hosted chapter links, and each opens its own guide.

Harness: [`qa/exploratory/cockpit-guide-search-path-b/journey.mjs`](../../../qa/exploratory/cockpit-guide-search-path-b/journey.mjs)
