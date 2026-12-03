# mcp-admin-revoke-only-selected-oauth-client

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Revoke only the selected OAuth client  
**Who:** Workspace administrator  
**Given:** Managed Cloud signed release, synthetic clients and workflow, isolated Compose project.  
**When:** Revoke one registered client while the second remains connected, then call the same workflow through both clients.  
**Read back through:** Released HTTP MCP, independent HTTP APIs and Chromium Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Revocation ends only the named client connection and leaves the other client able to start work.

Harness: [`qa/mcp-boundaries/journey.mjs`](../../../qa/mcp-boundaries/journey.mjs)
