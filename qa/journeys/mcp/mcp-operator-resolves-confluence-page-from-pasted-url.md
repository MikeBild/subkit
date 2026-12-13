# mcp-operator-resolves-confluence-page-from-pasted-url

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Identify a pasted page and discover matching API templates.  
**Who:** Integration operator  
**Given:** An isolated workspace with the built-in templates and an independent reader.  
**When:** Submit a direct page link, the corresponding service API URL and an unrelated service API URL to MCP and HTTP.  
**Read back through:** MCP and HTTP  
**Status:** automated · suite `launcher-mcp-integration-discovery`

**Then (acceptance criteria):**

1. Resolve the numeric page ID from the direct link.
2. Match each service API URL to its own template.
3. Keep the independent HTTP candidate lists and the before-and-after connector inventory consistent.

Harness: [`qa/exploratory/mcp-integration-discovery/journey.mjs`](../../../qa/exploratory/mcp-integration-discovery/journey.mjs)
