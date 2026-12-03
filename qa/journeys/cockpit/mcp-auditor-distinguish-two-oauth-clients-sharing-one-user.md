# mcp-auditor-distinguish-two-oauth-clients-sharing-one-user

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Distinguish two OAuth applications sharing one workspace user  
**Who:** Audit reviewer  
**Given:** Signed release on managed Cloud, isolated workspace, synthetic accounts and workflow.  
**When:** Start the same workflow through two OAuth clients owned by the same user, then select the left client by recorded actor and client.  
**Read back through:** HTTP MCP, independent HTTP and Chromium Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The exact audit filter separates real executions belonging to different OAuth apps of the same user.

Harness: [`qa/mcp-boundaries/journey.mjs`](../../../qa/mcp-boundaries/journey.mjs)
