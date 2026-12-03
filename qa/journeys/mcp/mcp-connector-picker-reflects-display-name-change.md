# mcp-connector-picker-reflects-display-name-change

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Changing an integration display name updates its MCP picker title at the same URI.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented MCP operation and independently reopen the result.  
**Read back through:** MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Changing an integration display name updates its MCP picker title at the same URI.

Harness: [`qa/exploratory/mcp-resource-picker/journey.mjs`](../../../qa/exploratory/mcp-resource-picker/journey.mjs)
