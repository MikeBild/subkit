# mcp-connector-uncategorized-block-discovery

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A connector saved without a category appears in the other block, and filtering by the returned block excludes a categorized peer.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the synthetic workspace through MCP and verify the observed IDs through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-draft-and-uncategorized`

**Then (acceptance criteria):**

1. A connector saved without a category appears in the other block, and filtering by the returned block excludes a categorized peer.

Harness: [`qa/exploratory/mcp-draft-and-uncategorized/journey.mjs`](../../../qa/exploratory/mcp-draft-and-uncategorized/journey.mjs)
