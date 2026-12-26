# mcp-health-resource-matches-independent-operator-digest

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The advertised operator digest resource provides the same health summary as the independent HTTP API.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented MCP operation and independently reopen the result.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-qa14493-mcp`

**Then (acceptance criteria):**

1. The advertised operator digest resource provides the same health summary as the independent HTTP API.

Harness: [`qa/mcp/qa14493/journey.mjs`](../../../qa/mcp/qa14493/journey.mjs)
