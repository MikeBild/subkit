# clipper-http-restored-draft-origin-survives-discard-recovery

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Discard and recovery update the inbox state but retain the original restored-draft source snapshot.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Move or restore a synthetic item and verify the state through an independent workspace identity.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Discard and recovery update the inbox state but retain the original restored-draft source snapshot.

Harness: [`qa/exploratory/clipper-desktop-http-relocation/journey.mjs`](../../../qa/exploratory/clipper-desktop-http-relocation/journey.mjs)
