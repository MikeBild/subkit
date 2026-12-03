# mcp-connector-template-resolves-inventory-uri

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The advertised Connector template resolves a saved integration and exposes its existing identifier.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented MCP operation and independently reopen the result.  
**Read back through:** MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The advertised Connector template resolves a saved integration and exposes its existing identifier.

Harness: [`qa/exploratory/mcp-resource-picker/journey.mjs`](../../../qa/exploratory/mcp-resource-picker/journey.mjs)
