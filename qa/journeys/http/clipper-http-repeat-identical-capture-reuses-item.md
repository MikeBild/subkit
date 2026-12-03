# clipper-http-repeat-identical-capture-reuses-item

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A retry of the same capture returns its original ID without a second entry.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented intake behavior with synthetic items and reopen through an independent workspace member.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A retry of the same capture returns its original ID without a second entry.

Harness: [`qa/exploratory/clipper-desktop-http-inbox-fidelity/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-inbox-fidelity/journey.mjs)
