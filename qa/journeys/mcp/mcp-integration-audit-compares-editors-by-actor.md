# mcp-integration-audit-compares-editors-by-actor

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Filtering the integration ledger by actor selects only that actor’s changes, independently of subscription ID.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use MCP and independently reopen the integration through Engine HTTP.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-qa14493-mcp`

**Then (acceptance criteria):**

1. Filtering the integration ledger by actor selects only that actor’s changes, independently of subscription ID.

Harness: [`qa/mcp/qa14493/journey.mjs`](../../../qa/mcp/qa14493/journey.mjs)
