# clipper-key-without-collect-right-is-refused-with-guidance

Web Clipper journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A collector saves a key that can only view collected items; settings and popup name the missing intake:write right, Collect stores nothing, and the draft stays.  
**Who:** Web Clipper collector  
**Given:** Hosted ubuntu-24.04, signed Clipper ZIP and signed Engine verified against the signed checksum manifest, isolated Engine with timestamped Engine log.  
**When:** A collector saves a key that can only view collected items; settings and popup name the missing intake:write right, Collect stores nothing, and the draft stays.  
**Read back through:** Signed Web Clipper in Chromium on hosted Linux with Engine HTTP readback  
**Status:** automated · suite `clipper-nightly`

**Then (acceptance criteria):**

1. The message “Your account cannot collect clips. Ask for the intake:write permission. Your draft is still saved.” is shown (Ask your workspace administrator for `intake:read` and `intake:write`. Your draft stays saved).

Harness: [`qa/exploratory/clipper-nightly/suite.mjs`](../../../qa/exploratory/clipper-nightly/suite.mjs)
