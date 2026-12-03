# mcp-workflow-category-pages-without-overlap

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Explicit pages cover the category exactly once, preserve total, and clear has_more on the final and empty pages.  
**Who:** Integration operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** List synthetic workflows through MCP and verify against independent HTTP reads.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-mcp-workflow-lists`

**Then (acceptance criteria):**

1. Explicit pages cover the category exactly once, preserve total, and clear has_more on the final and empty pages.

Harness: [`qa/exploratory/mcp-workflow-lists/journey.mjs`](../../../qa/exploratory/mcp-workflow-lists/journey.mjs)
