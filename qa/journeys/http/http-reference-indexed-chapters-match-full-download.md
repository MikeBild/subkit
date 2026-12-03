# http-reference-indexed-chapters-match-full-download

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Follow a published CLI documentation link and compare the standalone chapter with its section of the full corpus.  
**Who:** Documentation reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Follow a published CLI documentation link and compare the standalone chapter with its section of the full corpus.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-reference-b`

**Then (acceptance criteria):**

1. The CLI chapter linked by the text index matches the CLI source section of the complete download.

Harness: [`qa/exploratory/engine-http-reference-b/journey.mjs`](../../../qa/exploratory/engine-http-reference-b/journey.mjs)
