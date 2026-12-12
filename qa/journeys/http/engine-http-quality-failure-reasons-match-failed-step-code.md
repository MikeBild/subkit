# engine-http-quality-failure-reasons-match-failed-step-code

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The failure reason and its count match the independent execution-step receipt.  
**Who:** Workspace operations administrator  
**Given:** Managed Cloud with signed Engine, isolated PostgreSQL, synthetic workflow executions and a separate HTTP reader.  
**When:** The failure reason and its count match the independent execution-step receipt.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-workflow-quality-b`

**Then (acceptance criteria):**

1. The failure reason and its count match the independent execution-step receipt.

Harness: [`qa/exploratory/engine-http-workflow-quality-b/journey.mjs`](../../../qa/exploratory/engine-http-workflow-quality-b/journey.mjs)
