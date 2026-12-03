# mcp-auditor-recover-bounded-pages-while-new-runs-arrive

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reconstruct a bounded audit window while another run arrives  
**Who:** Audit reviewer  
**Given:** Signed release on managed Cloud, isolated workspace, synthetic accounts and workflow.  
**When:** Record five workflow starts, page through their bounded audit filter and start one more between pages.  
**Read back through:** HTTP MCP, independent HTTP and Chromium Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The saved bounded audit result remains complete across continuation cursors when a later execution starts.

Harness: [`qa/mcp-boundaries/journey.mjs`](../../../qa/mcp-boundaries/journey.mjs)
