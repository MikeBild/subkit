# files-human-description-filter-excludes-cleared

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Show a human-authored description in the human filter and remove the entry from that filter after clearing it.  
**Who:** Intake curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Save a manual description, list human-described files, then clear the description.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A manual description appears under the human filter and clearing it removes the file from that filter while retaining its identity.

Harness: [`qa/exploratory/file-catalog-fields/journey.mjs`](../../../qa/exploratory/file-catalog-fields/journey.mjs)
