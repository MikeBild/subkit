# package-export-kind-selection-excludes-uncalled-resource-kind

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Export a selected resource kind while excluding a different stored kind.  
**Who:** Package operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Export the same category once for workflows and once for files, then preview both.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A workflow-only export excludes a file in the same category; a file-only control includes the file and excludes the workflow.

Harness: [`qa/exploratory/package-archive-contract/journey.mjs`](../../../qa/exploratory/package-archive-contract/journey.mjs)
