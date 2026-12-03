# mcp-knowledge-list-missing-category-discloses-neighboring-options

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Discover valid alternate categories after selecting a category with no sources.  
**Who:** Knowledge reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Discover valid alternate categories after selecting a category with no sources.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-knowledge-reader-b`

**Then (acceptance criteria):**

1. A category with no records gives an empty selected list and points to sources in other actual catalog blocks.

Harness: [`qa/exploratory/mcp-knowledge-reader-b/journey.mjs`](../../../qa/exploratory/mcp-knowledge-reader-b/journey.mjs)
