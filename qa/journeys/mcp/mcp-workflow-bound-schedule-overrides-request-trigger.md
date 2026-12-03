# mcp-workflow-bound-schedule-overrides-request-trigger

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Binding an active schedule makes it the effective workflow trigger while the original request declaration remains intact.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the synthetic workspace through MCP and verify the observed IDs through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-placeholders-and-bound-schedule`

**Then (acceptance criteria):**

1. Binding an active schedule makes it the effective workflow trigger while the original request declaration remains intact.

Harness: [`qa/exploratory/mcp-placeholders-and-bound-schedule/journey.mjs`](../../../qa/exploratory/mcp-placeholders-and-bound-schedule/journey.mjs)
