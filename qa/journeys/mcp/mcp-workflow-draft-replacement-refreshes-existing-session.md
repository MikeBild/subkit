# mcp-workflow-draft-replacement-refreshes-existing-session

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Opt-in detail follows the latest saved inactive draft while keeping the active version intact.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the synthetic workspace through MCP and verify the observed IDs through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-draft-refresh-and-connector-address`

**Then (acceptance criteria):**

1. Opt-in detail follows the latest saved inactive draft while keeping the active version intact.

Harness: [`qa/exploratory/mcp-draft-refresh-and-connector-address/journey.mjs`](../../../qa/exploratory/mcp-draft-refresh-and-connector-address/journey.mjs)
