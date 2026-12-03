# mcp-file-resource-title-reflects-rename-at-stable-uri

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Observe the renamed file title at its existing resource URI after a separate HTTP metadata edit.  
**Who:** MCP catalog operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Observe the renamed file title at its existing resource URI after a separate HTTP metadata edit.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-resource-lifecycle-b`

**Then (acceptance criteria):**

1. An HTTP filename edit refreshes the MCP picker label and title while retaining the original URI.

Harness: [`qa/exploratory/mcp-resource-lifecycle-b/journey.mjs`](../../../qa/exploratory/mcp-resource-lifecycle-b/journey.mjs)
