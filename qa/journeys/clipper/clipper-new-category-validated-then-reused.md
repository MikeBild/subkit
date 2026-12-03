# clipper-new-category-validated-then-reused

Web Clipper journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A collector types an invalid new category name and gets the documented validation message with nothing saved, then saves under a valid new name and picks that category again for the next page.  
**Who:** Web Clipper collector  
**Given:** Hosted ubuntu-24.04, signed Clipper ZIP and signed Engine verified against the signed checksum manifest, isolated Engine with timestamped Engine log.  
**When:** A collector types an invalid new category name and gets the documented validation message with nothing saved, then saves under a valid new name and picks that category again for the next page.  
**Read back through:** Signed Web Clipper in Chromium on hosted Linux with Engine HTTP readback  
**Status:** automated · suite `clipper-nightly`

**Then (acceptance criteria):**

1. 4. Pick a **Category**, or select **New category**. Names use lowercase letters, digits and hyphens, up to 40 characters.
2. The message “Choose a valid category before collecting." or "Enter a valid category.” is shown (Use lowercase letters, digits and hyphens, at most 40 characters).

Harness: [`qa/exploratory/clipper-nightly/suite.mjs`](../../../qa/exploratory/clipper-nightly/suite.mjs)
