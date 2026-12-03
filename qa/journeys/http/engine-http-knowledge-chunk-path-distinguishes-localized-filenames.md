# engine-http-knowledge-chunk-path-distinguishes-localized-filenames

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Select the exact Unicode bundle path without including a neighboring filename.  
**Who:** Knowledge maintainer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Select the exact Unicode bundle path without including a neighboring filename.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-knowledge-content-b`

**Then (acceptance criteria):**

1. The exact localized path containing a literal plus sign returns only that document, not a similarly named sibling.

Harness: [`qa/exploratory/engine-http-knowledge-content-b/journey.mjs`](../../../qa/exploratory/engine-http-knowledge-content-b/journey.mjs)
