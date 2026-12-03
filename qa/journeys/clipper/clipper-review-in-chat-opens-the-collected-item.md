# clipper-review-in-chat-opens-the-collected-item

Web Clipper journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** After collecting, “Review in chat” opens the engine chat for exactly the item that was collected.  
**Who:** Web Clipper collector  
**Given:** Hosted ubuntu-24.04, signed Clipper ZIP and signed Engine verified against the signed checksum manifest, isolated Engine with timestamped Engine log.  
**When:** After collecting, “Review in chat” opens the engine chat for exactly the item that was collected.  
**Read back through:** Signed Web Clipper in Chromium on hosted Linux with Engine HTTP readback  
**Status:** automated · suite `clipper-nightly`

**Then (acceptance criteria):**

1. On success, the popup says for example "Collected: research. Not yet admitted as knowledge or a skill." **Review in chat** starts the review right away.

Harness: [`qa/exploratory/clipper-nightly/suite.mjs`](../../../qa/exploratory/clipper-nightly/suite.mjs)
