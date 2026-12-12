# branding-member-fetches-mcp-logo-without-inline-metadata-bytes

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Retrieve the logo separately from MCP metadata  
**Who:** Workspace MCP author  
**Given:** Current-main server Engine, synthetic identities, independent credentials and disposable PostgreSQL and S3 storage.  
**When:** Read MCP branding metadata, fetch the saved logo explicitly over MCP, and compare it with independent HTTP bytes.  
**Read back through:** MCP authoring mode and independent HTTP  
**Status:** automated · suite `launcher-qa5-mcp`

**Then (acceptance criteria):**

1. MCP metadata reports the saved logo without inline bytes. The explicit MCP logo fetch returns the same normalized PNG as an independent HTTP read.

Harness: [`qa/mcp/qa5/journey.mjs`](../../../qa/mcp/qa5/journey.mjs)
