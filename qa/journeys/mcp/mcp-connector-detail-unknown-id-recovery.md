# mcp-connector-detail-unknown-id-recovery

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An unknown connector ID returns connector_not_found, and a subsequent valid ID succeeds in the same session.  
**Who:** Integration operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read synthetic workflow and connector details through MCP and confirm them through HTTP.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-mcp-detail-lookups`

**Then (acceptance criteria):**

1. An unknown connector ID returns connector_not_found, and a subsequent valid ID succeeds in the same session.

Harness: [`qa/exploratory/mcp-detail-lookups/journey.mjs`](../../../qa/exploratory/mcp-detail-lookups/journey.mjs)
