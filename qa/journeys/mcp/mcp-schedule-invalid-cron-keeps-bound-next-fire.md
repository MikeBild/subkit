# mcp-schedule-invalid-cron-keeps-bound-next-fire

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A rejected cron edit preserves the bound schedule and next run shown via MCP. A corrected edit changes the cron.  
**Who:** Workspace member  
**Given:** Synthetic connectors and two isolated workspace identities.  
**When:** Read the synthetic workspace through MCP and verify the observed IDs through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A rejected cron edit preserves the bound schedule and next run shown via MCP. A corrected edit changes the cron.

Harness: [`qa/exploratory/mcp-invalid-cron-and-graphql-detail/journey.mjs`](../../../qa/exploratory/mcp-invalid-cron-and-graphql-detail/journey.mjs)
