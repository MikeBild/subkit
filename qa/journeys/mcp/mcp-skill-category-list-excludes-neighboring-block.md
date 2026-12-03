# mcp-skill-category-list-excludes-neighboring-block

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find applicable skills in one named catalog block without including the neighboring block.  
**Who:** Skill curator  
**Given:** Signed standalone Engine, isolated synthetic Managed Cloud fixture.  
**When:** Find applicable skills in one named catalog block without including the neighboring block.  
**Read back through:** MCP and Engine HTTP  
**Status:** automated · suite `launcher-mcp-skill-catalog-b`

**Then (acceptance criteria):**

1. Filtering applicable skills by catalog block includes the two matching fixtures but excludes the applicable skill in the neighboring block.

Harness: [`qa/exploratory/mcp-skill-catalog-b/journey.mjs`](../../../qa/exploratory/mcp-skill-catalog-b/journey.mjs)
