# mcp-workflow-declared-schedule-is-unbound

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A declared schedule without a binding is reported as declared_unbound while an ordinary workflow has a request trigger.  
**Who:** Integration operator  
**Given:** Synthetic workflows and independent HTTP reader in an isolated signed Engine.  
**When:** Create a workflow with a schedule declaration and a request-triggered control. Verify the automatic schedule binding, remove it through HTTP, then reopen the workflow through MCP and an independent HTTP reader.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-mcp-integration-detail`

**Then (acceptance criteria):**

1. A declared schedule without a binding is reported as declared_unbound while an ordinary workflow has a request trigger.

Harness: [`qa/exploratory/mcp-integration-detail/journey.mjs`](../../../qa/exploratory/mcp-integration-detail/journey.mjs)
