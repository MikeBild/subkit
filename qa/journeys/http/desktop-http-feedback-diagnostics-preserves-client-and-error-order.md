# desktop-http-feedback-diagnostics-preserves-client-and-error-order

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Persist a Desktop diagnostic with ordered localized error labels  
**Who:** Desktop feedback author  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Persist a Desktop diagnostic with ordered localized error labels  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-desktop-http-feedback-contract-b`

**Then (acceptance criteria):**

1. A Desktop diagnostic stores the client and the supplied error timeline in order

Harness: [`qa/exploratory/desktop-http-feedback-contract-b/journey.mjs`](../../../qa/exploratory/desktop-http-feedback-contract-b/journey.mjs)
