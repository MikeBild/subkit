# mcp-workflow-detail-id-wins-over-slug

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** When both selectors are supplied, the detail lookup returns the workflow identified by ID.  
**Who:** Integration operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read synthetic workflow and connector details through MCP and confirm them through HTTP.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-mcp-detail-lookups`

**Then (acceptance criteria):**

1. When both selectors are supplied, the detail lookup returns the workflow identified by ID.

Harness: [`qa/exploratory/mcp-detail-lookups/journey.mjs`](../../../qa/exploratory/mcp-detail-lookups/journey.mjs)
