# http-execution-detail-correlates-original-trace-not-readback-request

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Retrieving a run under a fresh trace ID reports the original execution-start trace rather than the readback trace.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise a execution readback operation and read it back through an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Retrieving a run under a fresh trace ID reports the original execution-start trace rather than the readback trace.

Harness: [`qa/exploratory/http-execution-readback/journey.mjs`](../../../qa/exploratory/http-execution-readback/journey.mjs)
