# workflow-discover-no-input-as-explicit-none

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Distinguish a workflow needing no input from one with inferred fields.  
**Who:** Workflow operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Read an input-free workflow and an inferred-field control.  
**Read back through:** HTTP + CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A workflow with neither a declared schema nor references exposes none, not a synthetic input form.

Harness: [`qa/exploratory/workflow-input-behavior/journey.mjs`](../../../qa/exploratory/workflow-input-behavior/journey.mjs)
