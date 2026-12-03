# http-setup-rejects-unrecognized-field-before-applying-preference

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The strict setup schema rejects an unrecognized field and preserves the prior valid preference.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with a separate bearer credential and session.  
**When:** Update one setup field through HTTP and verify saved state through a separate session credential.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The strict setup schema rejects an unrecognized field and preserves the prior valid preference.

Harness: [`qa/exploratory/http-unlimited-choice-and-strict-setup/journey.mjs`](../../../qa/exploratory/http-unlimited-choice-and-strict-setup/journey.mjs)
