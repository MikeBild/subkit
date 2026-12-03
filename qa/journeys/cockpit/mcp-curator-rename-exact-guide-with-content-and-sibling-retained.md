# mcp-curator-rename-exact-guide-with-content-and-sibling-retained

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Rename the selected guide without changing its content or sibling  
**Who:** MCP operator  
**Given:** Signed v12.1.6 Engine, separate scoped MCP read and administration sessions for one synthetic operator, independent HTTP state and Cockpit. Deliberate transform fixture errors are expected; no external provider.  
**When:** Select the exact guide in MCP, approve once in Cockpit, confirm in MCP and reopen both guides independently.  
**Read back through:** Released MCP, Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Rename only the selected handbook. Preserve its content, history and similarly named sibling.

Harness: [`qa/exploratory/mcp-operator-cohort/journey.mjs`](../../../qa/exploratory/mcp-operator-cohort/journey.mjs)
