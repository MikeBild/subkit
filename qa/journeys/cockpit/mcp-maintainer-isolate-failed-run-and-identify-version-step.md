# mcp-maintainer-isolate-failed-run-and-identify-version-step

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Isolate a failed execution by workflow, revision and step  
**Who:** MCP operator  
**Given:** Signed v12.1.6 Engine, separate scoped MCP read and administration sessions for one synthetic operator, independent HTTP state and Cockpit. Deliberate transform fixture errors are expected; no external provider.  
**When:** Filter MCP execution history for each workflow, read the selected failure and compare the exact revision and step against HTTP and Cockpit.  
**Read back through:** Released MCP, Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Filter failed runs to the intended workflow and trace the exact failure version and step despite a neighboring workflow.

Harness: [`qa/exploratory/mcp-operator-cohort/journey.mjs`](../../../qa/exploratory/mcp-operator-cohort/journey.mjs)
