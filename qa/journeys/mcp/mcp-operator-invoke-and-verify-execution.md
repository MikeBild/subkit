# mcp-operator-invoke-and-verify-execution

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Run a workflow from MCP and verify the resulting execution across interfaces  
**Who:** MCP operator  
**Given:** Synthetic user-owned credential and isolated tenant with the documented admin-mode override. Default product-mode discovery does not expose the same tools.  
**When:** Invoke the published synthetic transform via MCP. Discover exactly one new execution and independently confirm matching execution and workflow IDs and succeeded state over MCP and HTTP.  
**Read back through:** Released MCP and public HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Ein MCP-Aufruf erzeugt genau eine erfolgreiche Ausführung des ausgewählten Workflows. MCP und HTTP liefern dieselben Ausführungs- und Workflow-IDs.
