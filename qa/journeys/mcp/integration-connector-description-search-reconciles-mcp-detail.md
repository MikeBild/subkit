# integration-connector-description-search-reconciles-mcp-detail

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A description-only keyword selects the intended integration and the same description is readable via MCP detail.  
**Who:** Workspace member  
**Given:** Current-main server Engine, synthetic identities, independent credentials and disposable PostgreSQL and S3 storage.  
**When:** Search HTTP integrations for a description-only keyword and compare the result with independent MCP detail.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-qa5-mcp`

**Then (acceptance criteria):**

1. A description-only keyword selects the intended integration and the same description is readable via MCP detail.

Harness: [`qa/mcp/qa5/journey.mjs`](../../../qa/mcp/qa5/journey.mjs)
