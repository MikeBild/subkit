# mcp-oauth-member-client-cannot-write-protected-workflow

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Preserve workflow metadata against a role-limited OAuth client  
**Who:** Workspace administrator  
**Given:** Managed Linux Cloud, isolated signed v12.1.6 Engine and Cockpit, synthetic principals and loopback fixtures.  
**When:** Authorize the same PKCE client in separate member and admin browser sessions, attempt the same MCP update and reopen the workflow.  
**Read back through:** Released HTTP MCP, independent HTTP APIs and Chromium Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A member OAuth client cannot change the workflow. The same client authorized as admin can.

Harness: [`qa/mcp-boundaries/journey.mjs`](../../../qa/mcp-boundaries/journey.mjs)
