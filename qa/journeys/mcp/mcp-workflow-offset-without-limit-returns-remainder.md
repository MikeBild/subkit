# mcp-workflow-offset-without-limit-returns-remainder

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An offset-only MCP request drops the already-read prefix and reports the same full filtered total.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the synthetic workspace through MCP and verify the observed IDs through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-description-and-workflow-offset`

**Then (acceptance criteria):**

1. An offset-only MCP request drops the already-read prefix and reports the same full filtered total.

Harness: [`qa/exploratory/mcp-description-and-workflow-offset/journey.mjs`](../../../qa/exploratory/mcp-description-and-workflow-offset/journey.mjs)
