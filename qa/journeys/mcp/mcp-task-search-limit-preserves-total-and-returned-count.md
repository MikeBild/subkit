# mcp-task-search-limit-preserves-total-and-returned-count

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Limit task search to one returned result while retaining the full number of matching tasks.  
**Who:** Task operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Limit task search to one returned result while retaining the full number of matching tasks.  
**Read back through:** MCP with independent Engine HTTP  
**Status:** automated · suite `launcher-mcp-task-catalog-b`

**Then (acceptance criteria):**

1. A one-row MCP task search reports the total of all matching tasks and does not include nonmatching titles.

Harness: [`qa/exploratory/mcp-task-catalog-b/journey.mjs`](../../../qa/exploratory/mcp-task-catalog-b/journey.mjs)
