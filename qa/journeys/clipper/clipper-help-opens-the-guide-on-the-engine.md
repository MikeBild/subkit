# clipper-help-opens-the-guide-on-the-engine

Web Clipper journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Help in the settings and in the popup opens the Web Clipper chapter on the connected engine for a collector signed in to that engine.  
**Who:** Web Clipper collector  
**Given:** Hosted ubuntu-24.04, signed Clipper ZIP and signed Engine verified against the signed checksum manifest, isolated Engine with timestamped Engine log.  
**When:** Help in the settings and in the popup opens the Web Clipper chapter on the connected engine for a collector signed in to that engine.  
**Read back through:** Signed Web Clipper in Chromium on hosted Linux with Engine HTTP readback  
**Status:** automated · suite `clipper-nightly`

**Then (acceptance criteria):**

1. The Web Clipper shows messages in the selected language. **Help** in the popup and in the settings opens this chapter on your engine.

Harness: [`qa/exploratory/clipper-nightly/suite.mjs`](../../../qa/exploratory/clipper-nightly/suite.mjs)
