# integration-http-pages-filtered-connector-catalog

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Page a connector category without mixing in other categories  
**Who:** Integration operator  
**Given:** Synthetic connector metadata, two identities and isolated signed Engine.  
**When:** Seed three matching connectors and an unrelated control; page the catalog by name at offsets 0, 2 and 4.  
**Read back through:** HTTP and MCP  
**Status:** automated · suite `launcher-mcp-connector-navigation`

**Then (acceptance criteria):**

1. Sorted category pages return each matching connector once, keep the same filtered total and reject a zero limit.

Harness: [`qa/exploratory/mcp-connector-navigation/journey.mjs`](../../../qa/exploratory/mcp-connector-navigation/journey.mjs)
