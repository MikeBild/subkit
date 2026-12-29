# engine-installer-powershell-retains-windows-binary-and-destination

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Receive the Windows-native installer with its executable and user-local destination intact.  
**Who:** Release operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Read the Windows PowerShell installer twice and inspect the native asset and destination defaults.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-qa14509-http-installer-files`

**Then (acceptance criteria):**

1. The Windows route serves a PowerShell script that selects the Windows x64 executable and a user-local Programs destination.

Harness: [`qa/http-installer-files/qa14509/cases.mjs`](../../../qa/http-installer-files/qa14509/cases.mjs)
