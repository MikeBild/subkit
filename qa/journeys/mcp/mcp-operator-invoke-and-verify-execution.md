# mcp-operator-invoke-and-verify-execution

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Run a workflow from MCP and verify the resulting execution across interfaces  
**Who:** MCP operator  
**Given:** Synthetic user-owned credential and isolated tenant with the documented admin-mode override. Default product-mode discovery does not expose the same tools.  
**When:** Invoke the published synthetic transform via MCP. Discover exactly one new execution and independently confirm matching execution and workflow IDs and succeeded state over MCP and HTTP.  
**Read back through:** Released MCP and public HTTP  
**Status:** automated · suite `launcher-qa14499-mcp`

**Then (acceptance criteria):**

1. One MCP call creates exactly one successful execution of the selected workflow. MCP and HTTP return the same execution and workflow IDs.

Harness: [`qa/mcp/qa14499/journey.mjs`](../../../qa/mcp/qa14499/journey.mjs)
