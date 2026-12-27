# usage-reconcile-effective-cache-savings-across-mcp-http-cli

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reconcile cached input savings in HTTP, MCP and CLI  
**Who:** Workspace Usage operator  
**Given:** Isolated managed Linux, synthetic persisted ledger, signed release assets.  
**When:** Use a priced cached call and an equal uncached control to compare outlay and savings across surfaces.  
**Read back through:** Signed Engine HTTP and CLI and HTTP MCP  
**Status:** automated · suite `launcher-qa14502-mcp`

**Then (acceptance criteria):**

1. A 50,000-token cache read at 2 USD instead of 10 USD per million saves 0.40 USD. The uncached control saves zero. Formula, HTTP, MCP and CLI agree.

Harness: [`qa/mcp/qa14502/cases.mjs`](../../../qa/mcp/qa14502/cases.mjs)
