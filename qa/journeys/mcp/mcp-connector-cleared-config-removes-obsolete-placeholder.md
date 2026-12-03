# mcp-connector-cleared-config-removes-obsolete-placeholder

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Clearing a saved connector configuration removes its configuration token while keeping the base URL token.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the synthetic workspace through MCP and verify the observed IDs through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-timezone-edit-and-cleared-config`

**Then (acceptance criteria):**

1. Clearing a saved connector configuration removes its configuration token while keeping the base URL token.

Harness: [`qa/exploratory/mcp-timezone-edit-and-cleared-config/journey.mjs`](../../../qa/exploratory/mcp-timezone-edit-and-cleared-config/journey.mjs)
