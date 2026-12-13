# operator-is-refused-plain-http-to-remote-address-in-cockpit

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The administrator saves HTTP and HTTPS addresses for Web and MCP connectors in the Cockpit.  
**Who:** Workspace administrator  
**Given:** Isolated local workspace, committed ordinary Cockpit driver, synthetic example.test addresses; connection operations blocked by the browser harness.  
**When:** Save HTTP and HTTPS example.test addresses for Web and MCP with sign-in None, save the http://localhost:<port>/none control, and try an invalid address for each type. A second administrator reads every saved address.  
**Read back through:** Cockpit (Chromium) and HTTP  
**Status:** automated · suite `launcher-operator-is-refused-plain-http-to-remote-address-in-cockpit`

**Then (acceptance criteria):**

1. Valid HTTP and HTTPS addresses for both Web and MCP advance to sign-in and save successfully.
2. Independent readback returns the exact address and connector type for all four remote cases and the existing localhost HTTP control.
3. Invalid Web and MCP addresses stay on the service step with “Enter an address with http:// or https://.” and create no connector.

Harness: [`qa/exploratory/operator-is-refused-plain-http-to-remote-address-in-cockpit/decide.mjs`](../../../qa/exploratory/operator-is-refused-plain-http-to-remote-address-in-cockpit/decide.mjs)
