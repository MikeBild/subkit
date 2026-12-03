# mcp-task-search-summary-includes-specific-cockpit-link

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A task found by search links directly to that task rather than its similarly named neighbor.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented MCP operation and independently reopen the result.  
**Read back through:** MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A task found by search links directly to that task rather than its similarly named neighbor.

Harness: [`qa/exploratory/mcp-task-operating-state/journey.mjs`](../../../qa/exploratory/mcp-task-operating-state/journey.mjs)
