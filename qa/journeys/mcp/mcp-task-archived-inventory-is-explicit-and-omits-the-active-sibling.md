# mcp-task-archived-inventory-is-explicit-and-omits-the-active-sibling

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopen an archived task through its explicit MCP lifecycle inventory without showing its active sibling.  
**Who:** Task operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Reopen an archived task through its explicit MCP lifecycle inventory without showing its active sibling.  
**Read back through:** MCP with independent Engine HTTP  
**Status:** automated · suite `launcher-mcp-task-catalog-b`

**Then (acceptance criteria):**

1. An archived task only appears in the explicitly archived listing and remains independently readable as history.

Harness: [`qa/exploratory/mcp-task-catalog-b/journey.mjs`](../../../qa/exploratory/mcp-task-catalog-b/journey.mjs)
