# mcp-knowledge-picker-hides-archived-source

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Archiving a knowledge source removes it from the MCP picker while leaving a distinct active source available.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented MCP operation and independently reopen the result.  
**Read back through:** MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Archiving a knowledge source removes it from the MCP picker while leaving a distinct active source available.

Harness: [`qa/exploratory/mcp-resource-picker/journey.mjs`](../../../qa/exploratory/mcp-resource-picker/journey.mjs)
