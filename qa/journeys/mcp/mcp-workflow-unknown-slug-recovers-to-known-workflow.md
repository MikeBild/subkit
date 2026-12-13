# mcp-workflow-unknown-slug-recovers-to-known-workflow

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An unknown workflow slug returns workflow_not_found, then a known slug succeeds in the same session.  
**Who:** Integration operator  
**Given:** Synthetic workflows and independent HTTP reader in an isolated signed Engine.  
**When:** Read synthetic workflow and connector details through MCP and confirm them through HTTP.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-mcp-discovery-empty-cases`

**Then (acceptance criteria):**

1. An unknown workflow slug returns workflow_not_found, then a known slug succeeds in the same session.

Harness: [`qa/exploratory/mcp-discovery-empty-cases/journey.mjs`](../../../qa/exploratory/mcp-discovery-empty-cases/journey.mjs)
