# mcp-prompt-reopens-edited-instructions-in-current-session

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An already-connected MCP client reads the new saved instructions after an HTTP body edit.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented MCP operation and independently reopen the result.  
**Read back through:** MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An already-connected MCP client reads the new saved instructions after an HTTP body edit.

Harness: [`qa/exploratory/mcp-prompt-invocation/journey.mjs`](../../../qa/exploratory/mcp-prompt-invocation/journey.mjs)
