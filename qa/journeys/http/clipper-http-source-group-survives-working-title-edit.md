# clipper-http-source-group-survives-working-title-edit

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Renaming a saved clip preserves its source-site group in the independently loaded inbox.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented intake behavior with synthetic items and reopen through an independent workspace member.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Renaming a saved clip preserves its source-site group in the independently loaded inbox.

Harness: [`qa/exploratory/clipper-desktop-http-inbox-fidelity/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-inbox-fidelity/journey.mjs)
