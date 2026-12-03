# clipper-http-recapture-evidence-attributes-second-collector

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** When a second collector recaptures a shared source, the first collector remains on the item and the evidence names the second collector.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. When a second collector recaptures a shared source, the first collector remains on the item and the evidence names the second collector.

Harness: [`qa/exploratory/clipper-desktop-http-provenance-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-provenance-b/journey.mjs)
