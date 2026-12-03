# mcp-curator-reconstructs-complete-skill-candidate-queue

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Vollständige Liste vorgeschlagener Skills über MCP rekonstruieren  
**Who:** Workspace skill curator  
**Given:** Managed Cloud Linux with verified release assets and five actual skill candidates generated through Cockpit using synthetic loopback fixtures.  
**When:** Read four proposed skill candidate pages with limit 2. Compare the queue with an independently authenticated list, signed terminal review and a reopened browser session.  
**Read back through:** Streamable HTTP MCP, independent HTTP, signed CLI and Chromium Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Five proposed candidates, ordered newest first, occupy pages of 2, 2, 1, then 0. Every page reports total 5. HTTP, CLI review and Cockpit show the same candidates.

Harness: [`qa/exploratory/skill-candidate-decisions/pagination.mjs`](../../../qa/exploratory/skill-candidate-decisions/pagination.mjs)
