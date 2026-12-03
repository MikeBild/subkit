# mcp-workflow-unicode-description-refresh

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Replacing a workflow description preserves the exact Unicode text and active version when read through the existing MCP session.  
**Who:** Integration operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read synthetic workflow details through MCP and confirm saved metadata through HTTP.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-mcp-workflow-metadata`

**Then (acceptance criteria):**

1. Replacing a workflow description preserves the exact Unicode text and active version when read through the existing MCP session.

Harness: [`qa/exploratory/mcp-workflow-metadata/journey.mjs`](../../../qa/exploratory/mcp-workflow-metadata/journey.mjs)
