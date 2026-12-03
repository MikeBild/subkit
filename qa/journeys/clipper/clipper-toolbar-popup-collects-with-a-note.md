# clipper-toolbar-popup-collects-with-a-note

Web Clipper journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A collector opens the Web Clipper from its toolbar icon on an article, writes why it is interesting and collects; the item keeps the note.  
**Who:** Web Clipper collector  
**Given:** Hosted ubuntu-24.04, signed Clipper ZIP and signed Engine verified against the signed checksum manifest, isolated Engine with timestamped Engine log.  
**When:** A collector opens the Web Clipper from its toolbar icon on an article, writes why it is interesting and collects; the item keeps the note.  
**Read back through:** Signed Web Clipper in Chromium on hosted Linux with Engine HTTP readback  
**Status:** automated · suite `clipper-nightly`

**Then (acceptance criteria):**

1. 1. In the toolbar, select the "SubKit Clipper" icon.
2. 3. Optional: fill in **Why is this interesting?**.
3. 7. Select **Collect**.

Harness: [`qa/exploratory/clipper-nightly/suite.mjs`](../../../qa/exploratory/clipper-nightly/suite.mjs)
