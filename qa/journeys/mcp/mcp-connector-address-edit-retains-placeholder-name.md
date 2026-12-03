# mcp-connector-address-edit-retains-placeholder-name

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Editing a base URL exposes the new address in an existing MCP session and retains the same connector placeholder.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the synthetic workspace through MCP and verify the observed IDs through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-draft-refresh-and-connector-address`

**Then (acceptance criteria):**

1. Editing a base URL exposes the new address in an existing MCP session and retains the same connector placeholder.

Harness: [`qa/exploratory/mcp-draft-refresh-and-connector-address/journey.mjs`](../../../qa/exploratory/mcp-draft-refresh-and-connector-address/journey.mjs)
