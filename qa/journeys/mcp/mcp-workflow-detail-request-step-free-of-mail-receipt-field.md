# mcp-workflow-detail-request-step-free-of-mail-receipt-field

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** An ordinary workflow without transactional mail does not advertise a transactional mail receipt array.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with two independent member identities.  
**When:** Exercise the documented MCP operation and independently reopen the result.  
**Read back through:** MCP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An ordinary workflow without transactional mail does not advertise a transactional mail receipt array.

Harness: [`qa/exploratory/mcp-workflow-descriptors/journey.mjs`](../../../qa/exploratory/mcp-workflow-descriptors/journey.mjs)
