# catalog-category-counts-reconcile-distinct-resource-kinds

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reconcile shared category inventory totals by resource kind across CLI and HTTP.  
**Who:** Catalog curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Classify one item of each of three kinds, confirm each object with a separate HTTP reader and compare the signed CLI categories list.  
**Read back through:** HTTP + CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. One workflow, one file and one inbox item in the same category contribute one to each kind and three in total in both HTTP and CLI.

Harness: [`qa/exploratory/category-counters/journey.mjs`](../../../qa/exploratory/category-counters/journey.mjs)
