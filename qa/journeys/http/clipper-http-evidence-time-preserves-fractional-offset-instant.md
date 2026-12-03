# clipper-http-evidence-time-preserves-fractional-offset-instant

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Evidence from a recapture preserves the full captured instant including milliseconds when submitted with a UTC offset.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented HTTP operation and independently reopen the result.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Evidence from a recapture preserves the full captured instant including milliseconds when submitted with a UTC offset.

Harness: [`qa/exploratory/clipper-desktop-http-provenance-b/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-provenance-b/journey.mjs)
