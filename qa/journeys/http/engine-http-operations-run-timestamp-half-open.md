# engine-http-operations-run-timestamp-half-open

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** One recorded execution belongs to the window starting at its start instant, but not to an earlier window ending at that instant.  
**Who:** Workspace operations administrator  
**Given:** Managed Cloud, signed local Engine binary, isolated PostgreSQL and synthetic HTTP fixtures.  
**When:** One recorded execution belongs to the window starting at its start instant, but not to an earlier window ending at that instant.  
**Read back through:** Engine HTTP  
**Status:** automated · suite `launcher-engine-http-operations-figures-b`

**Then (acceptance criteria):**

1. One recorded execution belongs to the window starting at its start instant, but not to an earlier window ending at that instant.

Harness: [`qa/exploratory/engine-http-operations-figures-b/journey.mjs`](../../../qa/exploratory/engine-http-operations-figures-b/journey.mjs)
