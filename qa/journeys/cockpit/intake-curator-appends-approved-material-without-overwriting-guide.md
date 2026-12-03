# intake-curator-appends-approved-material-without-overwriting-guide

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Add a reviewed supplement while retaining an existing guide  
**Who:** Knowledge curator  
**Given:** Managed Cloud Linux; signed Engine and CLI, synthetic isolated workspace, Cockpit when applicable, built-in mock, and independent readback.  
**When:** Confirm an initial bundle, then review and confirm a supplement targeted at its current version; reopen the bundle under a different identity.  
**Read back through:** Cockpit, Intake and Knowledge HTTP API  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Confirm a proposal targeting the reviewed version of a populated knowledge bundle. A different member retrieves both the preexisting guidance and the approved addition; the same bundle ID and the captured provenance survive.

Harness: [`qa/knowledge-intake/journey.mjs`](../../../qa/knowledge-intake/journey.mjs)
