# integration-mcp-driver-precedes-key-classification

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A header-authenticated MCP integration is classified under MCP. Only the header-authenticated HTTP integration appears under keys.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the synthetic workspace through MCP and verify confirmation metrics and connector lists independently through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-integration-classification`

**Then (acceptance criteria):**

1. A header-authenticated MCP integration is classified under MCP. Only the header-authenticated HTTP integration appears under keys.

Harness: [`qa/exploratory/mcp-integration-classification/journey.mjs`](../../../qa/exploratory/mcp-integration-classification/journey.mjs)
