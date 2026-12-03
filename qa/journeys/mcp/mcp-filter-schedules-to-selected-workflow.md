# mcp-filter-schedules-to-selected-workflow

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep the schedule inventory scoped to the selected workflow  
**Who:** Integration administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read only the schedules for the chosen workflow and exclude the independently persisted sibling.  
**Read back through:** MCP with independent Engine HTTP  
**Status:** automated · suite `launcher-mcp-integration-inventory`

**Then (acceptance criteria):**

1. Each MCP workflow filter returns only its own saved schedule including its timezone. Neither selected schedule appears in the sibling result.

Harness: [`qa/exploratory/mcp-integration-inventory/journey.mjs`](../../../qa/exploratory/mcp-integration-inventory/journey.mjs)
