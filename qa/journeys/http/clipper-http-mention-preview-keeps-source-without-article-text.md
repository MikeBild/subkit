# clipper-http-mention-preview-keeps-source-without-article-text

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A title search returns a source preview with its URL but without article text or a collector annotation.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Collect synthetic items and verify the filter via an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A title search returns a source preview with its URL but without article text or a collector annotation.

Harness: [`qa/exploratory/clipper-desktop-http-references/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-references/journey.mjs)
