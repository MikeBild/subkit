# mcp-connector-category-move-refreshes-existing-session

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find a relocated connector in an open MCP session  
**Who:** Integration operator  
**Given:** Synthetic connector metadata, two identities and isolated signed Engine.  
**When:** Read both category lists, move one connector over HTTP, and read both again without reconnecting.  
**Read back through:** MCP and HTTP  
**Status:** automated · suite `launcher-mcp-connector-navigation`

**Then (acceptance criteria):**

1. A connector moved to a new category appears there and disappears from the old list in the existing MCP session.

Harness: [`qa/exploratory/mcp-connector-navigation/journey.mjs`](../../../qa/exploratory/mcp-connector-navigation/journey.mjs)
