# auditor-exports-complete-ledger-beyond-list-ceiling

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Export the complete audit ledger beyond the 500-event list ceiling  
**Who:** Workspace auditor  
**Given:** Signed runner-selected current-main Engine and CLI, isolated PostgreSQL and object storage, synthetic writer and separate reader.  
**When:** Stream a filtered audit ledger with more than 500 persisted events to a CLI output file, then reconcile every ID and order against independently paginated HTTP reads.  
**Read back through:** Signed Linux CLI export and independently paged HTTP audit list  
**Status:** automated · suite `launcher-qa3-1`

**Then (acceptance criteria):**

1. The filtered CLI NDJSON file contains every persisted update once and in the same order as independent page-by-page HTTP readback.

Harness: [`qa/cli/catalog-audit/journey.mjs`](../../../qa/cli/catalog-audit/journey.mjs)
