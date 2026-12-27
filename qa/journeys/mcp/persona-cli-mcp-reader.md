# persona-cli-mcp-reader

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Determine whether the terminal and MCP client refer to the same completed work  
**Who:** Operator handing off a completed execution to an MCP client  
**Given:** Isolated synthetic release workspace. The setup supplies an existing draft or execution; the user's lookup is performed through public product interfaces.  
**When:** Read a known execution in the CLI; initialize an MCP session, discover get_execution and read that execution through the client.  
**Read back through:** Released CLI and MCP over HTTP  
**Status:** automated · suite `launcher-qa14502-mcp`

**Then (acceptance criteria):**

1. Both surfaces identify the same successful execution. Neither client returns a different execution or workflow.

Harness: [`qa/mcp/qa14502/cases.mjs`](../../../qa/mcp/qa14502/cases.mjs)
