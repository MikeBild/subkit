# catalog-category-counts-reconcile-distinct-resource-kinds

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reconcile shared category inventory totals by resource kind across CLI and HTTP.  
**Who:** Catalog curator  
**Given:** Signed runner-selected current-main Engine and CLI, isolated PostgreSQL and object storage, synthetic writer and separate reader.  
**When:** Classify one item of each of three kinds, confirm each object with a separate HTTP reader and compare the signed CLI categories list.  
**Read back through:** HTTP + CLI  
**Status:** automated · suite `launcher-qa3-3`

**Then (acceptance criteria):**

1. One workflow, one file and one inbox item in the same category contribute one to each kind and three in total in both HTTP and CLI.

Harness: [`qa/cli/catalog-audit/journey.mjs`](../../../qa/cli/catalog-audit/journey.mjs)
