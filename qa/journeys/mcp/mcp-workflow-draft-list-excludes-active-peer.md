# mcp-workflow-draft-list-excludes-active-peer

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The draft status filter returns only draft workflows in a category containing both draft and active entries.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the synthetic workspace through MCP and verify the observed IDs through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-draft-and-uncategorized`

**Then (acceptance criteria):**

1. The draft status filter returns only draft workflows in a category containing both draft and active entries.

Harness: [`qa/exploratory/mcp-draft-and-uncategorized/journey.mjs`](../../../qa/exploratory/mcp-draft-and-uncategorized/journey.mjs)
