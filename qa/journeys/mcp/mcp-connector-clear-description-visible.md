# mcp-connector-clear-description-visible

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Clearing a connector description is visible immediately in MCP and HTTP, with the connector identity intact.  
**Who:** Integration operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read synthetic workflow and connector details through MCP and confirm them through HTTP.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-mcp-request-and-connector-description`

**Then (acceptance criteria):**

1. Clearing a connector description is visible immediately in MCP and HTTP, with the connector identity intact.

Harness: [`qa/exploratory/mcp-request-and-connector-description/journey.mjs`](../../../qa/exploratory/mcp-request-and-connector-description/journey.mjs)
