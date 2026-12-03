# http-reference-service-descriptor-verifies-downloaded-bytes

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Verify the signed-release documentation bytes against the service descriptor before accepting a refresh.  
**Who:** Documentation reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Verify the signed-release documentation bytes against the service descriptor before accepting a refresh.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-reference-b`

**Then (acceptance criteria):**

1. A caller can verify the bytes of the linked documentation bundle, canonical index, and complete text export against the live service descriptor.

Harness: [`qa/exploratory/engine-http-reference-b/journey.mjs`](../../../qa/exploratory/engine-http-reference-b/journey.mjs)
