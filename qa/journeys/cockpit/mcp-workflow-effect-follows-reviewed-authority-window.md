# mcp-workflow-effect-follows-reviewed-authority-window

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep an MCP-triggered outbound write within its approved window  
**Who:** Workflow reviewer  
**Given:** Managed Linux Cloud, isolated signed v12.1.6 Engine and Cockpit, synthetic principals and loopback fixtures.  
**When:** Invoke the published workflow before approval, after dismissing the review, after confirming bounded authority and again after real expiry.  
**Read back through:** Released HTTP MCP, independent HTTP APIs and Chromium Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Only a call made during the confirmed time window delivers the synthetic write.

Harness: [`qa/mcp-boundaries/journey.mjs`](../../../qa/mcp-boundaries/journey.mjs)
