# mcp-file-resource-read-records-client-source

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An MCP file read is audited as a download attributed to MCP, and browsing the picker alone does not create a download record.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented MCP operation and independently reopen the result.  
**Read back through:** MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An MCP file read is audited as a download attributed to MCP, and browsing the picker alone does not create a download record.

Harness: [`qa/exploratory/mcp-resource-picker/journey.mjs`](../../../qa/exploratory/mcp-resource-picker/journey.mjs)
