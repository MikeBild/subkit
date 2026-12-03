# mcp-inbound-slug-collision-preserves-original-binding

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reusing an inbound slug for a different workflow returns a conflict and MCP still points to the original binding.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Use MCP and independently reopen the integration through Engine HTTP.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-mcp-integration-maintenance`

**Then (acceptance criteria):**

1. Reusing an inbound slug for a different workflow returns a conflict and MCP still points to the original binding.

Harness: [`qa/exploratory/mcp-integration-maintenance/journey.mjs`](../../../qa/exploratory/mcp-integration-maintenance/journey.mjs)
