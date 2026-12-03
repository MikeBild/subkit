# mcp-prompt-unknown-argument-retries-without-values

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An undeclared argument gets an explicit InvalidParams response, and omitting it opens the unchanged instructions.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented MCP operation and independently reopen the result.  
**Read back through:** MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An undeclared argument gets an explicit InvalidParams response, and omitting it opens the unchanged instructions.

Harness: [`qa/exploratory/mcp-prompt-invocation/journey.mjs`](../../../qa/exploratory/mcp-prompt-invocation/journey.mjs)
