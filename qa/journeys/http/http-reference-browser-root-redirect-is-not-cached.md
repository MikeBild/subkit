# http-reference-browser-root-redirect-is-not-cached

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Open the root as a browser, then verify a non-browser caller fetches the Markdown index instead of a cached redirect.  
**Who:** Documentation reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Open the root as a browser, then verify a non-browser caller fetches the Markdown index instead of a cached redirect.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-reference-b`

**Then (acceptance criteria):**

1. A browser receives a temporary, non-cacheable Cockpit redirect, while a Markdown client at the same URL receives the actual index.

Harness: [`qa/exploratory/engine-http-reference-b/journey.mjs`](../../../qa/exploratory/engine-http-reference-b/journey.mjs)
