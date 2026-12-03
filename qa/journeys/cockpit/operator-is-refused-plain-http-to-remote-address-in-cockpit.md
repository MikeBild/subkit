# operator-is-refused-plain-http-to-remote-address-in-cockpit

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The administrator cannot connect a remote service over plain http in the web Cockpit, while http to localhost stays possible.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Cockpit: Connectors > Add connector > Set up by hand with http://api.example.com (web service) and http://mcp.example.com/mcp (MCP server), then http://localhost:<port>/none as control; a second administrator's key lists the stored connectors.  
**Read back through:** Cockpit (Chromium) and HTTP  
**Status:** automated · suite `launcher-operator-is-refused-plain-http-to-remote-address-in-cockpit`

**Then (acceptance criteria):**

1. Enter an address with https://. A local server such as localhost also works with http://. (The Cockpit refuses http:// to a remote address and stores nothing; http://localhost is accepted.)

Harness: [`qa/exploratory/operator-is-refused-plain-http-to-remote-address-in-cockpit/decide.mjs`](../../../qa/exploratory/operator-is-refused-plain-http-to-remote-address-in-cockpit/decide.mjs)
