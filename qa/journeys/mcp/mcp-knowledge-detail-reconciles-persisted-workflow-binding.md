# mcp-knowledge-detail-reconciles-persisted-workflow-binding

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Verify MCP identifies the independently saved workflow-specific context.  
**Who:** Knowledge reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Verify MCP identifies the independently saved workflow-specific context.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-knowledge-reader-b`

**Then (acceptance criteria):**

1. The MCP detail identifies the saved workflow-specific knowledge binding and does not confuse it with a global sibling.

Harness: [`qa/exploratory/mcp-knowledge-reader-b/journey.mjs`](../../../qa/exploratory/mcp-knowledge-reader-b/journey.mjs)
