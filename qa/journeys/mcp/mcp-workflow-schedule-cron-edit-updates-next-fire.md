# mcp-workflow-schedule-cron-edit-updates-next-fire

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Editing the cron updates the upcoming run instant in an existing MCP session while preserving the bound schedule and timezone.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the synthetic workspace through MCP and verify the observed IDs through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-cron-and-page-ceiling`

**Then (acceptance criteria):**

1. Editing the cron updates the upcoming run instant in an existing MCP session while preserving the bound schedule and timezone.

Harness: [`qa/exploratory/mcp-cron-and-page-ceiling/journey.mjs`](../../../qa/exploratory/mcp-cron-and-page-ceiling/journey.mjs)
