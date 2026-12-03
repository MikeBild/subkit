# auditor-exports-complete-ledger-beyond-list-ceiling

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Vollständigen Audit-Export über der 500er-Listengrenze abrufen  
**Who:** Workspace auditor  
**Given:** Signed v12.1.6 Engine on Managed Cloud Linux, synthetic fixtures, independent readback, verified teardown.  
**When:** Stream a filtered audit ledger with more than 500 persisted events to a CLI output file, then reconcile every ID and order against independently paginated HTTP reads.  
**Read back through:** Signed Linux CLI export and independently paged HTTP audit list  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The filtered CLI NDJSON file contains every persisted update once and in the same order as independent page-by-page HTTP readback.

Harness: [`qa/exploratory/audit-export-and-outcomes/journey.mjs`](../../../qa/exploratory/audit-export-and-outcomes/journey.mjs)
