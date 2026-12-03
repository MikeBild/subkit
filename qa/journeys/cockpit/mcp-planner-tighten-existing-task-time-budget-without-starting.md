# mcp-planner-tighten-existing-task-time-budget-without-starting

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Tighten a saved task time budget before dispatch  
**Who:** MCP operator  
**Given:** Signed v12.1.6 Engine, separate scoped MCP read and administration sessions for one synthetic operator, independent HTTP state and Cockpit. Deliberate transform fixture errors are expected; no external provider.  
**When:** Approve the revision-aware MCP time-budget change and reopen the target and sibling without launching either.  
**Read back through:** Released MCP, Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Tighten the selected existing task time budget before dispatch. Preserve its criterion and sibling and leave both tasks unstarted.

Harness: [`qa/exploratory/mcp-operator-cohort/journey.mjs`](../../../qa/exploratory/mcp-operator-cohort/journey.mjs)
