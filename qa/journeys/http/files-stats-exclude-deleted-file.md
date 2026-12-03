# files-stats-exclude-deleted-file

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Delete one synthetic file and reconcile the inventory and statistics against its surviving sibling.  
**Who:** Intake curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Delete a synthetic file then compare the independent file list and statistics.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Deleting one file removes it from the independent list and live file statistics, while retaining the sibling.

Harness: [`qa/exploratory/file-retention/journey.mjs`](../../../qa/exploratory/file-retention/journey.mjs)
