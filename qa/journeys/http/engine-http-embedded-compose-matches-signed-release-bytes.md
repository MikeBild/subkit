# engine-http-embedded-compose-matches-signed-release-bytes

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Download the Engine self-host topology and independently compare its bytes against the signed release Compose checksum.  
**Who:** Engine operator  
**Given:** Signed standalone Engine, isolated synthetic Managed Cloud fixture.  
**When:** Download the Engine self-host topology and independently compare its bytes against the signed release Compose checksum.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-probe-artifacts-b`

**Then (acceptance criteria):**

1. The public Compose document is the exact signed release asset and identifies its published media type and filename.

Harness: [`qa/exploratory/engine-http-probe-artifacts-b/journey.mjs`](../../../qa/exploratory/engine-http-probe-artifacts-b/journey.mjs)
