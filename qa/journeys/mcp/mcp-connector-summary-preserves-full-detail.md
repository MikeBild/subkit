# mcp-connector-summary-preserves-full-detail

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The catalog limits a long connector description to 300 characters with an ellipsis while detail retains the original.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the synthetic workspace through MCP and verify the observed IDs through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-description-and-workflow-offset`

**Then (acceptance criteria):**

1. The catalog limits a long connector description to 300 characters with an ellipsis while detail retains the original.

Harness: [`qa/exploratory/mcp-description-and-workflow-offset/journey.mjs`](../../../qa/exploratory/mcp-description-and-workflow-offset/journey.mjs)
