# mcp-knowledge-search-empty-tag-filter-suggests-persisted-topic

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** When a tag-filtered search is empty, reconcile its recovery hints with stored source tags.  
**Who:** Knowledge reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** When a tag-filtered search is empty, reconcile its recovery hints with stored source tags.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-knowledge-reader-b`

**Then (acceptance criteria):**

1. An empty search caused by an unknown tag names that tag and suggests a topic tag from the independently saved catalog.

Harness: [`qa/exploratory/mcp-knowledge-reader-b/journey.mjs`](../../../qa/exploratory/mcp-knowledge-reader-b/journey.mjs)
