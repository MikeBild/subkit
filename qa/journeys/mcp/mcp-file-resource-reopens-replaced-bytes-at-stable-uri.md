# mcp-file-resource-reopens-replaced-bytes-at-stable-uri

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopen the same MCP resource after the original bytes are replaced.  
**Who:** MCP catalog operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Reopen the same MCP resource after the original bytes are replaced.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-resource-lifecycle-b`

**Then (acceptance criteria):**

1. Replacing the content preserves the file resource URI and makes the new content readable in an existing MCP session.

Harness: [`qa/exploratory/mcp-resource-lifecycle-b/journey.mjs`](../../../qa/exploratory/mcp-resource-lifecycle-b/journey.mjs)
