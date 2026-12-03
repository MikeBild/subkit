# mcp-integration-audit-selects-multiple-actions

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A comma-separated audit action filter returns the edit and deletion, excluding both creation events.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use MCP and independently reopen the integration through Engine HTTP.  
**Read back through:** MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A comma-separated audit action filter returns the edit and deletion, excluding both creation events.

Harness: [`qa/exploratory/mcp-integration-audit/journey.mjs`](../../../qa/exploratory/mcp-integration-audit/journey.mjs)
