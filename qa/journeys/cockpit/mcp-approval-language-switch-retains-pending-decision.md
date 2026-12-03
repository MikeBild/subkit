# mcp-approval-language-switch-retains-pending-decision

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Decline the same pending decision after switching review languages  
**Who:** Workflow reviewer  
**Given:** Signed release on managed Cloud, isolated workspace, synthetic accounts and workflow.  
**When:** Open the pending MCP approval, switch from English to German and back, then decline and reopen independently.  
**Read back through:** HTTP MCP, independent HTTP and Chromium Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Changing the pending review language preserves the same request and leaves the target unchanged until the user decides.

Harness: [`qa/mcp-boundaries/journey.mjs`](../../../qa/mcp-boundaries/journey.mjs)
