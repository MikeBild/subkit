# mcp-workflow-reports-paused-schedule-without-reverting-trigger

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Pausing a schedule keeps it as the effective trigger and marks it paused. Resuming restores its active state.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the synthetic workspace through MCP and verify the observed IDs through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-paused-schedule-and-config-refresh`

**Then (acceptance criteria):**

1. Pausing a schedule keeps it as the effective trigger and marks it paused. Resuming restores its active state.

Harness: [`qa/exploratory/mcp-paused-schedule-and-config-refresh/journey.mjs`](../../../qa/exploratory/mcp-paused-schedule-and-config-refresh/journey.mjs)
