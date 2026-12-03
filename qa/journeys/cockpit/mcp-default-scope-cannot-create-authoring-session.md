# mcp-default-scope-cannot-create-authoring-session

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Require explicit MCP authoring scope before creating a draft conversation  
**Who:** Workflow author  
**Given:** Managed Linux Cloud, isolated signed v12.1.6 Engine and Cockpit, synthetic principals and loopback fixtures.  
**When:** Attempt conversation_start with a wildcard key and repeat under a key with explicit authoring scope, checking the saved conversation list.  
**Read back through:** Released HTTP MCP, independent HTTP APIs and Chromium Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The default scope cannot create an authoring conversation. An explicit authoring scope can.

Harness: [`qa/mcp-boundaries/journey.mjs`](../../../qa/mcp-boundaries/journey.mjs)
