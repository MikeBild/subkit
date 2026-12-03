# mcp-expired-key-cannot-start-another-execution

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Prevent an expired MCP key from starting another execution  
**Who:** Workflow operator  
**Given:** Managed Linux Cloud, isolated signed v12.1.6 Engine and Cockpit, synthetic principals and loopback fixtures.  
**When:** Run a stocked workflow before real key expiry, retry in the same session after expiry, then run the active-key control.  
**Read back through:** Released HTTP MCP, independent HTTP APIs and Chromium Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An expired key cannot add an execution to the workflow history.

Harness: [`qa/mcp-boundaries/journey.mjs`](../../../qa/mcp-boundaries/journey.mjs)
