# mcp-execution-detail-reopens-persisted-localized-report

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Read the saved localized Markdown in a separate MCP session  
**Who:** Workflow operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the saved localized Markdown in a separate MCP session  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-run-readback-b`

**Then (acceptance criteria):**

1. MCP and an independent HTTP reader reopen the same exact localized report

Harness: [`qa/exploratory/mcp-run-readback-b/journey.mjs`](../../../qa/exploratory/mcp-run-readback-b/journey.mjs)
