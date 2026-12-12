# engine-http-operations-plain-workflow-does-not-inflate-task-run-metric

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A window with an ordinary workflow execution but no task runs has zero task runs.  
**Who:** Workspace operations administrator  
**Given:** Managed Cloud, signed local Engine binary, isolated PostgreSQL and synthetic HTTP fixtures.  
**When:** A window with an ordinary workflow execution but no task runs has zero task runs.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-operations-figures-b`

**Then (acceptance criteria):**

1. A window with an ordinary workflow execution but no task runs has zero task runs.

Harness: [`qa/exploratory/engine-http-operations-figures-b/journey.mjs`](../../../qa/exploratory/engine-http-operations-figures-b/journey.mjs)
