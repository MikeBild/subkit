# mcp-file-picker-counts-multibyte-content-bytes

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The picker presents the actual byte count of a non-ASCII text file rather than a character count.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented MCP operation and independently reopen the result.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-qa14490-mcp`

**Then (acceptance criteria):**

1. The picker presents the actual byte count of a non-ASCII text file rather than a character count.

Harness: [`qa/mcp/qa14490/journey.mjs`](../../../qa/mcp/qa14490/journey.mjs)
