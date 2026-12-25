# mcp-integration-audit-finds-http-edit-by-trace

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The recorded trace of a subscription edit selects that exact event in MCP, with independent HTTP agreement.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use MCP and independently reopen the integration through Engine HTTP.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-qa14496-mcp`

**Then (acceptance criteria):**

1. The recorded trace of a subscription edit selects that exact event in MCP, with independent HTTP agreement.

Harness: [`qa/mcp/qa14496/journey.mjs`](../../../qa/mcp/qa14496/journey.mjs)
