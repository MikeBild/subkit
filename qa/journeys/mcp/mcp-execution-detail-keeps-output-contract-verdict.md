# mcp-execution-detail-keeps-output-contract-verdict

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Match the structured verdict from independent HTTP after a valid workflow output  
**Who:** Workflow operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Match the structured verdict from independent HTTP after a valid workflow output  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-run-readback-b`

**Then (acceptance criteria):**

1. The structured output-contract verdict and step counts agree across a fresh MCP read and HTTP

Harness: [`qa/exploratory/mcp-run-readback-b/journey.mjs`](../../../qa/exploratory/mcp-run-readback-b/journey.mjs)
