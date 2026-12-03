# mcp-workflow-list-archived-category-excludes-active-control

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Combining the archived and category filters excludes both active workflows in the same category and archived workflows in other categories.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented MCP operation and independently reopen the result.  
**Read back through:** MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Combining the archived and category filters excludes both active workflows in the same category and archived workflows in other categories.

Harness: [`qa/exploratory/mcp-workflow-descriptors/journey.mjs`](../../../qa/exploratory/mcp-workflow-descriptors/journey.mjs)
