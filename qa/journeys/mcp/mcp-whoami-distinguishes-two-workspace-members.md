# mcp-whoami-distinguishes-two-workspace-members

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Two signed-in MCP sessions identify their respective accounts inside the same workspace.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the synthetic workspace through MCP and verify the observed IDs through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-driver-and-caller`

**Then (acceptance criteria):**

1. Two signed-in MCP sessions identify their respective accounts inside the same workspace.

Harness: [`qa/exploratory/mcp-driver-and-caller/journey.mjs`](../../../qa/exploratory/mcp-driver-and-caller/journey.mjs)
