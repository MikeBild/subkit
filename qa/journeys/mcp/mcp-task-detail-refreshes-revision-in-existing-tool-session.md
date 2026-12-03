# mcp-task-detail-refreshes-revision-in-existing-tool-session

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Open a task in an MCP session, update via a different identity over HTTP, and read the latest revision without reconnecting.  
**Who:** Task operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Open a task in an MCP session, update via a different identity over HTTP, and read the latest revision without reconnecting.  
**Read back through:** MCP with independent Engine HTTP  
**Status:** automated · suite `launcher-mcp-task-catalog-b`

**Then (acceptance criteria):**

1. A task detail opened again in the same tool session supplies the new revision and content after another administrator saves a definition.

Harness: [`qa/exploratory/mcp-task-catalog-b/journey.mjs`](../../../qa/exploratory/mcp-task-catalog-b/journey.mjs)
