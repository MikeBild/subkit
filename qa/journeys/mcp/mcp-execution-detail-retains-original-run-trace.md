# mcp-execution-detail-retains-original-run-trace

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Compare original run trace from MCP detail with independent HTTP readback  
**Who:** Workflow operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Compare original run trace from MCP detail with independent HTTP readback  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-run-readback-b`

**Then (acceptance criteria):**

1. MCP retains the same origin trace as HTTP, independently of the later request trace

Harness: [`qa/exploratory/mcp-run-readback-b/journey.mjs`](../../../qa/exploratory/mcp-run-readback-b/journey.mjs)
