# operator-connects-local-services-in-cockpit

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The administrator connects a service running on their own computer in the Cockpit, at localhost, 127.x and [::1], without sign-in and with an API key, and it works.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Cockpit: Connectors > Add connector > Set up by hand > Web service with http://<localhost|127.0.0.2|[::1]>:<port>/<none|bearer>, sign-in None or With key, Connect, then Test connection; a second administrator's key reads each connector back and the local service's own request log is checked.  
**Read back through:** Cockpit (Chromium) and HTTP  
**Status:** automated · suite `launcher-operator-connects-local-services-in-cockpit`

**Then (acceptance criteria):**

1. Local services start without sign-in. API key: SubKit sends the key as Authorization: Bearer <key>. (Each local address × sign-in is saved and tested in the Cockpit; the readback shows the stored config; the local service receives the request.)

Harness: [`qa/exploratory/operator-connects-local-services-in-cockpit/decide.mjs`](../../../qa/exploratory/operator-connects-local-services-in-cockpit/decide.mjs)
