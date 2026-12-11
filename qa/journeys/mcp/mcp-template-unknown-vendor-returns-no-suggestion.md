# mcp-template-unknown-vendor-returns-no-suggestion

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An unmatched vendor yields an empty suggestion roster, while a known vendor still gives its template.  
**Who:** Integration operator  
**Given:** Synthetic workflows and independent HTTP reader in an isolated signed Engine.  
**When:** Look up an unmatched vendor and a known vendor in the same MCP session. Read the connector catalog and inventory through HTTP.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-mcp-discovery-empty-cases`

**Then (acceptance criteria):**

1. An unmatched vendor yields an empty suggestion roster, while a known vendor still gives its template.

Harness: [`qa/exploratory/mcp-discovery-empty-cases/journey.mjs`](../../../qa/exploratory/mcp-discovery-empty-cases/journey.mjs)
