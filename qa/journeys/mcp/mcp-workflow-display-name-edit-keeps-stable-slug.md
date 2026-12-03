# mcp-workflow-display-name-edit-keeps-stable-slug

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Editing a display name does not invalidate the existing workflow slug reference.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented MCP operation and independently reopen the result.  
**Read back through:** MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Editing a display name does not invalidate the existing workflow slug reference.

Harness: [`qa/exploratory/mcp-workflow-descriptors/journey.mjs`](../../../qa/exploratory/mcp-workflow-descriptors/journey.mjs)
