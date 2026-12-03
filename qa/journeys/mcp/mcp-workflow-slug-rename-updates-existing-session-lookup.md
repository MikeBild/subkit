# mcp-workflow-slug-rename-updates-existing-session-lookup

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** After a workflow slug changes, the existing MCP session finds the same workflow by the new slug and reports the old slug absent.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the synthetic workspace through MCP and verify the observed IDs through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-schedule-removal-and-slug-refresh`

**Then (acceptance criteria):**

1. After a workflow slug changes, the existing MCP session finds the same workflow by the new slug and reports the old slug absent.

Harness: [`qa/exploratory/mcp-schedule-removal-and-slug-refresh/journey.mjs`](../../../qa/exploratory/mcp-schedule-removal-and-slug-refresh/journey.mjs)
