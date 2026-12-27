# mcp-operator-verify-pending-knowledge-change

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Verify that a proposed MCP knowledge rename has no effect before confirmation  
**Who:** MCP operator  
**Given:** Synthetic user-owned credential and isolated tenant with the documented admin-mode override. Default product-mode discovery does not expose the same tools.  
**When:** Request a rename through MCP, observe the confirmation envelope and read the unchanged name independently over HTTP. Completion and approval were outside the scope.  
**Read back through:** Released MCP and public HTTP  
**Status:** automated · suite `launcher-qa14499-mcp`

**Then (acceptance criteria):**

1. The rename requests a confirmation. While the confirmation is pending, an independent HTTP read under the same source ID returns the previous name.

Harness: [`qa/mcp/qa14499/journey.mjs`](../../../qa/mcp/qa14499/journey.mjs)
