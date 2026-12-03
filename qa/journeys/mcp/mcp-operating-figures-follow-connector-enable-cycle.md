# mcp-operating-figures-follow-connector-enable-cycle

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The enabled connector count follows disable and enable operations and matches the HTTP figures.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the synthetic workspace through MCP and verify counts or detail independently through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-connector-lifecycle`

**Then (acceptance criteria):**

1. The enabled connector count follows disable and enable operations and matches the HTTP figures.

Harness: [`qa/exploratory/mcp-connector-lifecycle/journey.mjs`](../../../qa/exploratory/mcp-connector-lifecycle/journey.mjs)
