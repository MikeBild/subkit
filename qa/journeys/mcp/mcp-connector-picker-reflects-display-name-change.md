# mcp-connector-picker-reflects-display-name-change

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Changing an integration display name updates its MCP picker title at the same URI.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented MCP operation and independently reopen the result.  
**Read back through:** MCP  
**Status:** automated · suite `launcher-qa14487-mcp`

**Then (acceptance criteria):**

1. Changing an integration display name updates its MCP picker title at the same URI.

Harness: [`qa/mcp/qa14487/journey.mjs`](../../../qa/mcp/qa14487/journey.mjs)
