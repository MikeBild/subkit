# mcp-app-budget-day-follows-assistant-timezone

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read the configured assistant budget time zone and next local midnight.  
**Who:** Workspace app administrator  
**Given:** Managed Cloud with a signed Engine, synthetic app configurations and independent HTTP administrator.  
**When:** Read the configured assistant budget time zone and next local midnight.  
**Read back through:** MCP with independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Read the configured assistant budget time zone and next local midnight.

Harness: [`qa/exploratory/mcp-app-readback-b/journey.mjs`](../../../qa/exploratory/mcp-app-readback-b/journey.mjs)
