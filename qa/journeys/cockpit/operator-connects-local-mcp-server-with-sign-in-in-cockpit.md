# operator-connects-local-mcp-server-with-sign-in-in-cockpit

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The administrator connects an MCP server running on their own computer in the Cockpit, at localhost, 127.x and [::1], with an API key in a header they name, and it works.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Cockpit: Connectors > Add connector > Set up by hand > MCP server with http://<localhost|127.0.0.2|[::1]>:<port>/mcp/header, sign-in With key > Custom header X-API-Key, Connect, then Test connection; a second administrator's key reads each connector and its tools back and the local MCP server's own request log is checked.  
**Read back through:** Cockpit (Chromium) and HTTP  
**Status:** automated · suite `launcher-operator-connects-local-mcp-server-with-sign-in-in-cockpit`

**Then (acceptance criteria):**

1. API key: SubKit sends the key in a header you name, for example X-API-Key. Save. SubKit checks the connection and lists the server’s tools. (Each local address is saved and tested in the Cockpit; the readback shows the stored config and the tools; the local MCP server receives the calls with the key in X-API-Key.)

Harness: [`qa/exploratory/operator-connects-local-mcp-server-with-sign-in-in-cockpit/decide.mjs`](../../../qa/exploratory/operator-connects-local-mcp-server-with-sign-in-in-cockpit/decide.mjs)
