# clipper-same-page-is-never-collected-twice

Web Clipper journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A collector collects a page, captures the same page again while its item is still open and selects Collect; SubKit adds the capture to that item and the inbox still holds one item.  
**Who:** Web Clipper collector  
**Given:** Hosted ubuntu-24.04, signed Clipper ZIP and signed Engine verified against the signed checksum manifest, isolated Engine with timestamped Engine log.  
**When:** A collector collects a page, captures the same page again while its item is still open and selects Collect; SubKit adds the capture to that item and the inbox still holds one item.  
**Read back through:** Signed Web Clipper in Chromium on hosted Linux with Engine HTTP readback  
**Status:** automated · suite `clipper-nightly`

**Then (acceptance criteria):**

1. If you collect a page whose item is still open in the **Inbox**, SubKit adds the new capture to that item instead of creating another one.

Harness: [`qa/exploratory/clipper-nightly/suite.mjs`](../../../qa/exploratory/clipper-nightly/suite.mjs)
