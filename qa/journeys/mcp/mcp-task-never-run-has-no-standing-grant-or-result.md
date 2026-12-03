# mcp-task-never-run-has-no-standing-grant-or-result

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A never-started synthetic task has neither a latest run nor live standing permission in MCP or HTTP detail.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented MCP operation and independently reopen the result.  
**Read back through:** MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A never-started synthetic task has neither a latest run nor live standing permission in MCP or HTTP detail.

Harness: [`qa/exploratory/mcp-task-operating-state/journey.mjs`](../../../qa/exploratory/mcp-task-operating-state/journey.mjs)
