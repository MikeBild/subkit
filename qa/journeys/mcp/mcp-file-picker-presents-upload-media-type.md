# mcp-file-picker-presents-upload-media-type

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The picker advertises the stored CSV media type and title rather than the generic file-template media type.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented MCP operation and independently reopen the result.  
**Read back through:** MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The picker advertises the stored CSV media type and title rather than the generic file-template media type.

Harness: [`qa/exploratory/mcp-resource-picker/journey.mjs`](../../../qa/exploratory/mcp-resource-picker/journey.mjs)
