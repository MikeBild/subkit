# operator-signs-in-to-local-test-server

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Sign in to local services and verify authenticated SDK negotiation at the saved dev connector destination  
**Status:** automated · suite `launcher-operator-signs-in-to-local-test-server`

**Then (acceptance criteria):**

1. No sign-in, Bearer and custom-header probes succeed; a wrong key is refused.
2. Local MCP OAuth completes without a public base URL; probe and inspection each retain all five authenticated rows at the saved dev connector destination: server/discover, initialize, notifications/initialized, then exactly GET stream and tools/list in either order (owner-approved concurrency, issue #1027).
