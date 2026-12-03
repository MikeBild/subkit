# mcp-task-list-offset-past-end-retains-total

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Moving past the last task produces an empty page without changing the catalog total.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented MCP operation and independently reopen the result.  
**Read back through:** MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Moving past the last task produces an empty page without changing the catalog total.

Harness: [`qa/exploratory/mcp-task-operating-state/journey.mjs`](../../../qa/exploratory/mcp-task-operating-state/journey.mjs)
