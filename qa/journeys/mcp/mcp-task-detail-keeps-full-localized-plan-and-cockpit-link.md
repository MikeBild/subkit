# mcp-task-detail-keeps-full-localized-plan-and-cockpit-link

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read the complete localized task plan and its exact Cockpit task link through MCP.  
**Who:** Task operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the complete localized task plan and its exact Cockpit task link through MCP.  
**Read back through:** MCP with independent Engine HTTP  
**Status:** automated · suite `launcher-mcp-task-catalog-b`

**Then (acceptance criteria):**

1. The MCP task detail preserves the localized plan, completion criterion and usable Cockpit path for the same saved ID.

Harness: [`qa/exploratory/mcp-task-catalog-b/journey.mjs`](../../../qa/exploratory/mcp-task-catalog-b/journey.mjs)
