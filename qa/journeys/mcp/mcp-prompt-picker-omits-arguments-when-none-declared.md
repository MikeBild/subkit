# mcp-prompt-picker-omits-arguments-when-none-declared

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A prompt with no declared inputs does not advertise an argument form, and it opens with an empty argument map.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented MCP operation and independently reopen the result.  
**Read back through:** MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A prompt with no declared inputs does not advertise an argument form, and it opens with an empty argument map.

Harness: [`qa/exploratory/mcp-prompt-invocation/journey.mjs`](../../../qa/exploratory/mcp-prompt-invocation/journey.mjs)
