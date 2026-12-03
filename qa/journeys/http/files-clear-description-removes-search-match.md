# files-clear-description-removes-search-match

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Remove a file description and verify a term present only there no longer returns the file.  
**Who:** Intake curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Add a unique description, search for its term, and clear the description.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Clearing an existing description removes the description-only search hit and keeps the file identity and name.

Harness: [`qa/exploratory/file-metadata-clear/journey.mjs`](../../../qa/exploratory/file-metadata-clear/journey.mjs)
