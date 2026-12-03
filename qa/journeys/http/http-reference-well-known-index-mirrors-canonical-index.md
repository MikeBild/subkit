# http-reference-well-known-index-mirrors-canonical-index

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Discover the documented well-known text index and obtain the same bytes as the canonical address.  
**Who:** Documentation reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Discover the documented well-known text index and obtain the same bytes as the canonical address.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-reference-b`

**Then (acceptance criteria):**

1. The well-known discovery route and the canonical index return the same Markdown bytes.

Harness: [`qa/exploratory/engine-http-reference-b/journey.mjs`](../../../qa/exploratory/engine-http-reference-b/journey.mjs)
