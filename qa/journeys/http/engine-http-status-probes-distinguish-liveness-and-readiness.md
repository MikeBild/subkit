# engine-http-status-probes-distinguish-liveness-and-readiness

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Distinguish liveness and readiness  
**Who:** Engine operator  
**Given:** Signed standalone Engine, isolated synthetic Managed Cloud fixture.  
**When:** Read both probe endpoints on the same running engine.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-probe-artifacts-b`

**Then (acceptance criteria):**

1. Liveness is minimal and readiness reports each dependency check.

Harness: [`qa/exploratory/engine-http-probe-artifacts-b/journey.mjs`](../../../qa/exploratory/engine-http-probe-artifacts-b/journey.mjs)
