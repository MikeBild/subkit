# usage-cancel-csv-export-before-confirming

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Cancel a Usage CSV export and export after reopening  
**Who:** Workspace Usage operator  
**Given:** Isolated managed Linux, synthetic persisted ledger, signed release assets.  
**When:** Close the confirmation pending and then confirm a new export.  
**Read back through:** Cockpit, independent HTTP and Python CSV reader  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Cancel closes the export dialog with no request or file. Reopening and confirming downloads a CSV whose two model values survive an independent parse.

Harness: [`qa/usage-controls/journey.mjs`](../../../qa/usage-controls/journey.mjs)
