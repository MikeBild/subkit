# mcp-execution-list-empty-workflow-reports-zero-total

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Return a genuine empty run history for a persisted workflow that never ran  
**Who:** Workflow operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Return a genuine empty run history for a persisted workflow that never ran  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-run-readback-b`

**Then (acceptance criteria):**

1. A saved workflow with no runs returns zero items, zero total and no continuation

Harness: [`qa/exploratory/mcp-run-readback-b/journey.mjs`](../../../qa/exploratory/mcp-run-readback-b/journey.mjs)
