# mcp-task-inventory-displays-absolute-once-time-and-recurring-zone

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read a one-time scheduled task and a recurring task side by side with their correct times and time zones.  
**Who:** Task operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read a one-time scheduled task and a recurring task side by side with their correct times and time zones.  
**Read back through:** MCP with independent Engine HTTP  
**Status:** automated · suite `launcher-mcp-task-catalog-b`

**Then (acceptance criteria):**

1. MCP shows distinct one-time and recurring schedule forms with the stored absolute time and specified time zone.

Harness: [`qa/exploratory/mcp-task-catalog-b/journey.mjs`](../../../qa/exploratory/mcp-task-catalog-b/journey.mjs)
