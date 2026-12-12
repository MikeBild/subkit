# integration-connector-disjoint-concurrent-edits-survive

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Concurrent partial edits to name and description both persist across HTTP and MCP.  
**Who:** Workspace member  
**Given:** Synthetic connectors and two isolated workspace identities.  
**When:** Two identities concurrently send partial edits to one synthetic connector, one changing only its name and one changing only its description. Then read the connector back through MCP and independently through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-connector-concurrent-edits`

**Then (acceptance criteria):**

1. Concurrent partial edits to name and description both persist across HTTP and MCP.

Harness: [`qa/mcp/concurrent-edits/journey.mjs`](../../../qa/mcp/concurrent-edits/journey.mjs)
