# mcp-schedule-upsert-reuses-workflow-schedule-id

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Saving another schedule for the same workflow updates its existing schedule ID without adding a second MCP inventory entry.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use MCP and independently reopen the integration through Engine HTTP.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-mcp-integration-maintenance`

**Then (acceptance criteria):**

1. Saving another schedule for the same workflow updates its existing schedule ID without adding a second MCP inventory entry.

Harness: [`qa/exploratory/mcp-integration-maintenance/journey.mjs`](../../../qa/exploratory/mcp-integration-maintenance/journey.mjs)
