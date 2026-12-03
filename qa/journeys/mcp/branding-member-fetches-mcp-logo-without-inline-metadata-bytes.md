# branding-member-fetches-mcp-logo-without-inline-metadata-bytes

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Retrieve the logo separately from MCP metadata  
**Who:** Workspace MCP author  
**Given:** Managed Cloud signed Linux Engine, disposable Compose project and synthetic accounts.  
**When:** Read workspace branding metadata without logo bytes, then explicitly retrieve the normalized logo via MCP and verify its identity via independent HTTP.  
**Read back through:** MCP authoring mode and independent HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. MCP metadata reports the saved logo without inline bytes. The explicit MCP logo fetch returns the same normalized PNG as an independent HTTP read.

Harness: [`qa/exploratory/settings-round2/journey.mjs`](../../../qa/exploratory/settings-round2/journey.mjs)
