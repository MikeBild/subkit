# clipper-unreachable-engine-keeps-draft-and-retries-once

Web Clipper journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The engine is unreachable when the collector selects Collect; the popup keeps the draft with the documented retry message, and after the engine is back, Try again stores exactly one item.  
**Who:** Web Clipper collector  
**Given:** Hosted ubuntu-24.04, signed Clipper ZIP and signed Engine verified against the signed checksum manifest, isolated Engine with timestamped Engine log.  
**When:** The engine is unreachable when the collector selects Collect; the popup keeps the draft with the documented retry message, and after the engine is back, Try again stores exactly one item.  
**Read back through:** Signed Web Clipper in Chromium on hosted Linux with Engine HTTP readback  
**Status:** automated · suite `clipper-nightly`

**Then (acceptance criteria):**

1. If saving fails, your draft stays in the Web Clipper. Trying again never creates a second item.
2. The message “Saving is not confirmed yet. Retry; your draft remains available.” is shown (The network or the engine failed. Select **Try again**).

Harness: [`qa/exploratory/clipper-nightly/suite.mjs`](../../../qa/exploratory/clipper-nightly/suite.mjs)
