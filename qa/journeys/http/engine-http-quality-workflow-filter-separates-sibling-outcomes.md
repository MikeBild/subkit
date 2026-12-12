# engine-http-quality-workflow-filter-separates-sibling-outcomes

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Filtering by workflow excludes the independent sibling workflow and its outcomes.  
**Who:** Workspace operations administrator  
**Given:** Managed Cloud with signed Engine, isolated PostgreSQL, synthetic workflow executions and a separate HTTP reader.  
**When:** Filtering by workflow excludes the independent sibling workflow and its outcomes.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-workflow-quality-b`

**Then (acceptance criteria):**

1. Filtering by workflow excludes the independent sibling workflow and its outcomes.

Harness: [`qa/exploratory/engine-http-workflow-quality-b/journey.mjs`](../../../qa/exploratory/engine-http-workflow-quality-b/journey.mjs)
