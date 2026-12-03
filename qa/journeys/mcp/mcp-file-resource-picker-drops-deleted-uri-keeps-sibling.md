# mcp-file-resource-picker-drops-deleted-uri-keeps-sibling

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Refresh MCP resource inventory after a file deletion and verify a neighboring file is still offered.  
**Who:** MCP catalog operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Refresh MCP resource inventory after a file deletion and verify a neighboring file is still offered.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-resource-lifecycle-b`

**Then (acceptance criteria):**

1. After an HTTP deletion the MCP resource picker excludes the deleted file and still includes the separate surviving file.

Harness: [`qa/exploratory/mcp-resource-lifecycle-b/journey.mjs`](../../../qa/exploratory/mcp-resource-lifecycle-b/journey.mjs)
