# files-clear-category-removes-filter-match

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Remove a file category while retaining the file and excluding it from its previous category filter.  
**Who:** Intake curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Set a named category and clear it using a separate metadata update.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** automated · suite `launcher-qa14509-http-installer-files`

**Then (acceptance criteria):**

1. Clearing the previous category assigns the default other category, removes the prior filter match, and keeps the original downloadable.

Harness: [`qa/http-installer-files/qa14509/cases.mjs`](../../../qa/http-installer-files/qa14509/cases.mjs)
