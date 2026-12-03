# package-preview-unmanaged-workflow-is-conflict-not-overwrite

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Identify an unmanaged workflow conflict without altering the destination.  
**Who:** Package operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Preview an archive whose workflow already exists unmanaged.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Preview identifies an existing unmanaged workflow as a conflict and changes neither its version nor the install history.

Harness: [`qa/exploratory/package-archive-contract/journey.mjs`](../../../qa/exploratory/package-archive-contract/journey.mjs)
