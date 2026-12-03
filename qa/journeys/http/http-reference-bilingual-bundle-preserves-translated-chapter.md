# http-reference-bilingual-bundle-preserves-translated-chapter

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read separate German and English versions of a documentation chapter from the live bundle and verify its version header.  
**Who:** Documentation reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read separate German and English versions of a documentation chapter from the live bundle and verify its version header.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-reference-b`

**Then (acceptance criteria):**

1. The JSON documentation bundle provides both localized Desktop sign-in chapters and puts its release version in the HTTP header.

Harness: [`qa/exploratory/engine-http-reference-b/journey.mjs`](../../../qa/exploratory/engine-http-reference-b/journey.mjs)
