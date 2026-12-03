# mcp-app-missing-sign-in-shows-next-action

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read the failing readiness check and next action for an app without a sign-in provider.  
**Who:** Workspace app administrator  
**Given:** Managed Cloud with a signed Engine, synthetic app configurations and independent HTTP administrator.  
**When:** Read the failing readiness check and next action for an app without a sign-in provider.  
**Read back through:** MCP with independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Read the failing readiness check and next action for an app without a sign-in provider.

Harness: [`qa/exploratory/mcp-app-readback-b/journey.mjs`](../../../qa/exploratory/mcp-app-readback-b/journey.mjs)
