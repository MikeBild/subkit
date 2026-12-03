# mcp-knowledge-resource-renders-persisted-markdown-chunk

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read the persisted localized Markdown content through a knowledge resource and compare the HTTP chunk.  
**Who:** MCP catalog operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the persisted localized Markdown content through a knowledge resource and compare the HTTP chunk.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-resource-lifecycle-b`

**Then (acceptance criteria):**

1. The Markdown resource renders the persisted localized chunk content also returned by independent HTTP.

Harness: [`qa/exploratory/mcp-resource-lifecycle-b/journey.mjs`](../../../qa/exploratory/mcp-resource-lifecycle-b/journey.mjs)
