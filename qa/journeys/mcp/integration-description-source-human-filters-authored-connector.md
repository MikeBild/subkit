# integration-description-source-human-filters-authored-connector

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An authored description is discoverable under human provenance and can be read in MCP detail.  
**Who:** Workspace member  
**Given:** Synthetic connectors and two isolated workspace identities.  
**When:** Read the synthetic workspace through MCP and verify confirmation metrics and connector lists independently through Engine HTTP.  
**Read back through:** MCP and Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An authored description is discoverable under human provenance and can be read in MCP detail.

Harness: [`qa/exploratory/mcp-connector-description-and-query/journey.mjs`](../../../qa/exploratory/mcp-connector-description-and-query/journey.mjs)
