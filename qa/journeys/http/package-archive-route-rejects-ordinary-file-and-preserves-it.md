# package-archive-route-rejects-ordinary-file-and-preserves-it

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep an ordinary file accessible but do not serve it as a package archive.  
**Who:** Package operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Ask the package route for an ordinary file and reopen it through the file route.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An ordinary file ID returns not_found on the package route without changing the original file, while a real archive is downloadable.

Harness: [`qa/exploratory/package-metadata-contract/journey.mjs`](../../../qa/exploratory/package-metadata-contract/journey.mjs)
