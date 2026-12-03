# operator-signs-in-to-local-mcp-server-with-oauth-in-cockpit

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The administrator connects an MCP server running on their own computer in the Cockpit, at localhost, 127.x and [::1], signs in once at its local authorization server, and SubKit keeps the sign-in alive on its own.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** 1. Use a local workspace with server.public_base_url unset. Start an HTTP MCP server at /mcp/oauth that advertises an OAuth authorization server on localhost at a second HTTP port. 2. In Cockpit, open Connectors, choose Add connector, then Set up by hand and MCP server. Enter a name and the MCP address using HTTP, localhost, the MCP port and /mcp/oauth. 3. Choose Next, With account, Next and Connect. On the saved connector’s Overview tab, choose Connect account. 4. After the sign-in response, choose Test connection. With a second administrator’s API key, read the saved connector using GET /v1/connectors/{id} and check its address and sign-in type. 5. If sign-in succeeds, list the tools. List them again after the access token expires and check the local servers’ request logs for a renewal. 6. Repeat with 127.0.0.2 and [::1] as the MCP host, keeping the same ports and authorization server.  
**Read back through:** Cockpit (Chromium) and HTTP  
**Status:** automated · suite `launcher-operator-signs-in-to-local-mcp-server-with-oauth-in-cockpit` · [#969](https://github.com/MikeBild/subkit/issues/969)

**Then (acceptance criteria):**

1. The MCP server names its own authorization server, which may also run locally. Sign in once in the browser. After that, SubKit renews the sign-in on its own, even when server.public_base_url is not set. (Each local address is saved, signed in and tested in the Cockpit; the readback shows the stored config and the tools; the local MCP server receives the issued token; after expiry the token is renewed without a second browser sign-in.)

Harness: [`qa/exploratory/operator-signs-in-to-local-mcp-server-with-oauth-in-cockpit/decide.mjs`](../../../qa/exploratory/operator-signs-in-to-local-mcp-server-with-oauth-in-cockpit/decide.mjs)
