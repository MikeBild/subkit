# integration-inventory-enabled-filters-partition-mcp-catalog

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The HTTP active and inactive views isolate the expected connector, while the unfiltered MCP catalog retains both.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Read the synthetic workspace through MCP and verify confirmation metrics and connector lists independently through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-confirmations-and-inventory`

**Then (acceptance criteria):**

1. The HTTP active and inactive views isolate the expected connector, while the unfiltered MCP catalog retains both.

Harness: [`qa/exploratory/mcp-confirmations-and-inventory/journey.mjs`](../../../qa/exploratory/mcp-confirmations-and-inventory/journey.mjs)
