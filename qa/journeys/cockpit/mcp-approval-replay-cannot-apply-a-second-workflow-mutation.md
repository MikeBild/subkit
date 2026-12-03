# mcp-approval-replay-cannot-apply-a-second-workflow-mutation

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Prevent a one-time approval from applying a second update  
**Who:** Workflow reviewer  
**Given:** Managed Cloud signed release, synthetic clients and workflow, isolated Compose project.  
**When:** Approve one metadata change, apply it, then repeat confirmation and read the workflow audit.  
**Read back through:** Released HTTP MCP, independent HTTP APIs and Chromium Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An approved workflow update commits once. Repeating its confirmation cannot create a second update.

Harness: [`qa/mcp-boundaries/journey.mjs`](../../../qa/mcp-boundaries/journey.mjs)
