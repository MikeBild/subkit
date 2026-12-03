# mcp-prompts-archiving-removes-published-entry

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Archiving a published skill removes only its prompt from an already-established picker session.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented MCP operation and independently reopen the result.  
**Read back through:** MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Archiving a published skill removes only its prompt from an already-established picker session.

Harness: [`qa/exploratory/mcp-prompt-invocation/journey.mjs`](../../../qa/exploratory/mcp-prompt-invocation/journey.mjs)
