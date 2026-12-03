# integration-catalog-category-order-keeps-uncategorized-last

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Grouping by category keeps uncategorized connectors at the end, even when an uncategorized connector sorts first by name.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the synthetic workspace through MCP and verify confirmation metrics and connector lists independently through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-integration-classification`

**Then (acceptance criteria):**

1. Grouping by category keeps uncategorized connectors at the end, even when an uncategorized connector sorts first by name.

Harness: [`qa/exploratory/mcp-integration-classification/journey.mjs`](../../../qa/exploratory/mcp-integration-classification/journey.mjs)
