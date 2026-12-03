# mcp-prompt-display-title-is-not-a-protocol-key

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Passing the human title as a prompt name is rejected, while the advertised protocol key opens the same skill.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented MCP operation and independently reopen the result.  
**Read back through:** MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Passing the human title as a prompt name is rejected, while the advertised protocol key opens the same skill.

Harness: [`qa/exploratory/mcp-prompt-invocation/journey.mjs`](../../../qa/exploratory/mcp-prompt-invocation/journey.mjs)
