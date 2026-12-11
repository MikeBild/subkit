# engine-http-quality-one-shot-rate-matches-three-terminal-runs

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Two successes and one failure yield a one-shot success rate of two thirds rounded to three decimals.  
**Who:** Workspace operations administrator  
**Given:** Managed Cloud with signed Engine, isolated PostgreSQL, synthetic workflow executions and a separate HTTP reader.  
**When:** Two successes and one failure yield a one-shot success rate of two thirds rounded to three decimals.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-workflow-quality-b`

**Then (acceptance criteria):**

1. Two successes and one failure yield a one-shot success rate of two thirds rounded to three decimals.

Harness: [`qa/exploratory/engine-http-workflow-quality-b/journey.mjs`](../../../qa/exploratory/engine-http-workflow-quality-b/journey.mjs)
