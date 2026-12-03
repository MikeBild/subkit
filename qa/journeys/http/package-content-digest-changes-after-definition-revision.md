# package-content-digest-changes-after-definition-revision

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Detect a change to exported workflow content while retaining the earlier package.  
**Who:** Package operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Save a new workflow revision and compare it with the prior export.  
**Read back through:** HTTP + ZIP inspection  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An updated workflow creates a different package content digest and the prior archive retained its prior workflow bytes.

Harness: [`qa/exploratory/package-metadata-contract/journey.mjs`](../../../qa/exploratory/package-metadata-contract/journey.mjs)
