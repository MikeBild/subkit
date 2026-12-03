# mcp-workflow-list-accepts-larger-page-limit-than-http

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** MCP accepts the documented 1000-entry page limit. HTTP accepts 200 but rejects 201, with the catalog unchanged.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the synthetic workspace through MCP and verify the observed IDs through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-cron-and-page-ceiling`

**Then (acceptance criteria):**

1. MCP accepts the documented 1000-entry page limit. HTTP accepts 200 but rejects 201, with the catalog unchanged.

Harness: [`qa/exploratory/mcp-cron-and-page-ceiling/journey.mjs`](../../../qa/exploratory/mcp-cron-and-page-ceiling/journey.mjs)
