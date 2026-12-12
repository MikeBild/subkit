# engine-http-quality-ordinary-failures-do-not-populate-post-repair

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An ordinary failed workflow with no applied repair is not counted as a post-repair outcome.  
**Who:** Workspace operations administrator  
**Given:** Managed Cloud with signed Engine, isolated PostgreSQL, synthetic workflow executions and a separate HTTP reader.  
**When:** An ordinary failed workflow with no applied repair is not counted as a post-repair outcome.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-workflow-quality-b`

**Then (acceptance criteria):**

1. An ordinary failed workflow with no applied repair is not counted as a post-repair outcome.

Harness: [`qa/exploratory/engine-http-workflow-quality-b/journey.mjs`](../../../qa/exploratory/engine-http-workflow-quality-b/journey.mjs)
