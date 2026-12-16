# integration-catalog-category-counts-cover-full-inventory

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A one-row integration page still returns complete category counts that agree with separate MCP lists.  
**Who:** Workspace member  
**Given:** Current-main server Engine, synthetic identities, independent credentials and disposable PostgreSQL and S3 storage.  
**When:** Read a one-row HTTP integration page and compare its full category counts with separate MCP category lists.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-qa5-mcp`

**Then (acceptance criteria):**

1. A one-row integration page still returns complete category counts that agree with separate MCP lists.

Harness: [`qa/mcp/qa5/journey.mjs`](../../../qa/mcp/qa5/journey.mjs)
