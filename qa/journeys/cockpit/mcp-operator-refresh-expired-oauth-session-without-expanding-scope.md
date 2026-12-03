# mcp-operator-refresh-expired-oauth-session-without-expanding-scope

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Refresh an expired OAuth session with its original scope  
**Who:** Workflow operator  
**Given:** Signed release on managed Cloud, isolated workspace, synthetic accounts and workflow.  
**When:** Use the advertised access lifetime, wait for real expiry, retry the established connection and obtain renewed access through the published refresh grant.  
**Read back through:** HTTP MCP, independent HTTP and Chromium Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A real expired OAuth client can recover via refresh and keep its original scope.

Harness: [`qa/mcp-boundaries/journey.mjs`](../../../qa/mcp-boundaries/journey.mjs)
