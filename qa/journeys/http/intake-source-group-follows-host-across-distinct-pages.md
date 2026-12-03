# intake-source-group-follows-host-across-distinct-pages

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Confirm that distinct source captures from the same host receive the same grouping key and another host gets its own key.  
**Who:** Intake curator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Capture two pages from one host and a third from a second host.  
**Read back through:** HTTP on signed Linux Engine  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Separate captures from the same source host share site:<host>. A capture from a different host gets a different group key.

Harness: [`qa/exploratory/intake-source-contract/journey.mjs`](../../../qa/exploratory/intake-source-contract/journey.mjs)
