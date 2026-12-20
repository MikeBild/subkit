# mcp-app-workflow-catalog-retains-assistant-marker

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find the configured assistant among app workflows without including the neighboring app.  
**Who:** Workspace app administrator  
**Given:** Managed Cloud with a signed Engine, synthetic app configurations and independent HTTP administrator.  
**When:** Find the configured assistant among app workflows without including the neighboring app.  
**Read back through:** MCP with independent HTTP readback  
**Status:** automated · suite `launcher-qa14482-mcp`

**Then (acceptance criteria):**

1. Find the configured assistant among app workflows without including the neighboring app.

Harness: [`qa/mcp/qa14482/journey.mjs`](../../../qa/mcp/qa14482/journey.mjs)
