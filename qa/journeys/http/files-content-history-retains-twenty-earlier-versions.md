# files-content-history-retains-twenty-earlier-versions

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Replace a file across the history retention boundary and independently read the twenty latest earlier versions.  
**Who:** Intake curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Replace a synthetic file 21 times and independently reopen its history and download.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. After 21 replacements, version 22 is current, versions 21 through 2 remain, and version 1 has aged out.

Harness: [`qa/exploratory/file-retention/journey.mjs`](../../../qa/exploratory/file-retention/journey.mjs)
