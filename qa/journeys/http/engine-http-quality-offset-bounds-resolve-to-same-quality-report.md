# engine-http-quality-offset-bounds-resolve-to-same-quality-report

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Equivalent offset and UTC intervals produce the same quality counts and canonical bounds.  
**Who:** Workspace operations administrator  
**Given:** Managed Cloud with signed Engine, isolated PostgreSQL, synthetic workflow executions and a separate HTTP reader.  
**When:** Equivalent offset and UTC intervals produce the same quality counts and canonical bounds.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-workflow-quality-b`

**Then (acceptance criteria):**

1. Equivalent offset and UTC intervals produce the same quality counts and canonical bounds.

Harness: [`qa/exploratory/engine-http-workflow-quality-b/journey.mjs`](../../../qa/exploratory/engine-http-workflow-quality-b/journey.mjs)
