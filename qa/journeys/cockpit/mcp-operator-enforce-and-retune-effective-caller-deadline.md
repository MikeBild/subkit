# mcp-operator-enforce-and-retune-effective-caller-deadline

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Enforce an effective MCP caller deadline and retune the same workflow  
**Who:** MCP operator  
**Given:** Signed v12.1.6 Engine, disposable workspace and owned loopback MCP receiver. Three released workflow calls and independent HTTP execution and step readback. The receiver continued local work after cancellation was requested.  
**When:** Run one approved workflow against fast and slow MCP calls at 1,000 ms, then rerun the same slow call at 3,500 ms.  
**Read back through:** Released MCP, Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Fast calls finish under the original caller budget. The over-budget call returns a terminal timeout and the same workflow and slow call succeed after increasing the budget.

Harness: [`qa/exploratory/mcp-timeout/journey.mjs`](../../../qa/exploratory/mcp-timeout/journey.mjs)
