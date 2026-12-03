# mcp-knowledge-resource-index-displays-updated-category-and-description

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Refresh the MCP resource index after a knowledge metadata edit and verify the projected catalog text and stable URI.  
**Who:** MCP catalog user  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Refresh the MCP resource index after a knowledge metadata edit and verify the projected catalog text and stable URI.  
**Read back through:** MCP with independent Engine HTTP  
**Status:** automated · suite `launcher-mcp-prompts-resources-b`

**Then (acceptance criteria):**

1. Following an HTTP metadata edit, a previously connected MCP reader retains the knowledge URI and shows the updated description with its category.

Harness: [`qa/exploratory/mcp-prompts-resources-b/journey.mjs`](../../../qa/exploratory/mcp-prompts-resources-b/journey.mjs)
