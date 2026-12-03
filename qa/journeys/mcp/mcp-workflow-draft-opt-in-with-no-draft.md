# mcp-workflow-draft-opt-in-with-no-draft

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A newly created workflow has the same active version in ordinary and draft-inclusive lookups. The inactive draft is explicitly null when requested.  
**Who:** Integration operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read synthetic workflow details through MCP and confirm saved metadata through HTTP.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-mcp-workflow-metadata`

**Then (acceptance criteria):**

1. A newly created workflow has the same active version in ordinary and draft-inclusive lookups. The inactive draft is explicitly null when requested.

Harness: [`qa/exploratory/mcp-workflow-metadata/journey.mjs`](../../../qa/exploratory/mcp-workflow-metadata/journey.mjs)
