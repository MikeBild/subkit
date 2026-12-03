# mcp-skill-inventory-reconstructs-title-ordered-pages

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reconstruct the complete tenant skill inventory using next_offset without missing or duplicating titles.  
**Who:** Skill curator  
**Given:** Signed standalone Engine, isolated synthetic Managed Cloud fixture.  
**When:** Reconstruct the complete tenant skill inventory using next_offset without missing or duplicating titles.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-skill-catalog-b`

**Then (acceptance criteria):**

1. Follow the continuation offset through the title-ordered skill inventory and reconstruct the same ordered collection as a second identity over HTTP.

Harness: [`qa/exploratory/mcp-skill-catalog-b/journey.mjs`](../../../qa/exploratory/mcp-skill-catalog-b/journey.mjs)
