# clipper-image-links-kept-without-upload

Web Clipper journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A page with a large image is collected; the image stays a link with an absolute address and no image bytes are sent to the engine.  
**Who:** Web Clipper collector  
**Given:** Hosted ubuntu-24.04, signed Clipper ZIP and signed Engine verified against the signed checksum manifest, isolated Engine with timestamped Engine log.  
**When:** A page with a large image is collected; the image stays a link with an absolute address and no image bytes are sent to the engine.  
**Read back through:** Signed Web Clipper in Chromium on hosted Linux with Engine HTTP readback  
**Status:** automated · suite `clipper-nightly`

**Then (acceptance criteria):**

1. It also keeps the source address, author and publish date when the page provides them. Image links stay in the text; the Web Clipper uploads no image files and no screenshots.

Harness: [`qa/exploratory/clipper-nightly/suite.mjs`](../../../qa/exploratory/clipper-nightly/suite.mjs)
