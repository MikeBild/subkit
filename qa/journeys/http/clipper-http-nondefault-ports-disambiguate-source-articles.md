# clipper-http-nondefault-ports-disambiguate-source-articles

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Same host and path on two distinct ports produce independent source articles.  
**Who:** Inbox collector  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Same host and path on two distinct ports produce independent source articles.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-clipper-desktop-http-collection-identity-b`

**Then (acceptance criteria):**

1. Matching host and path do not collapse independent pages served on different non-default ports.

Harness: [`qa/exploratory/clipper-desktop-http-collection-identity-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-collection-identity-b/journey.mjs)
