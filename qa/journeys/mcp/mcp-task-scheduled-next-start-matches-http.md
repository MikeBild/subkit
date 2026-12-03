# mcp-task-scheduled-next-start-matches-http

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A future once-only task reports its actual next-start instant consistently across MCP inventory and independent HTTP.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented MCP operation and independently reopen the result.  
**Read back through:** MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A future once-only task reports its actual next-start instant consistently across MCP inventory and independent HTTP.

Harness: [`qa/exploratory/mcp-task-operating-state/journey.mjs`](../../../qa/exploratory/mcp-task-operating-state/journey.mjs)
