# operator-blocks-and-reopens-local-connectors-without-restart

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Shut all connectors off from local services at once, and open them again, without restarting the engine, with both changes on record.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Connect a local HTTP service (http://localhost:<port>) and reach it; PUT /v1/settings/connectors.local_servers {"value":"deny"}; probe and call; PUT ... {"value":"allow"}; probe and call; a separate workspace admin reads GET /v1/audit-log?action=settings.changed&resource_id=connectors.local_servers.  
**Read back through:** Engine HTTP API with the operator's API key; loopback fixture service; audit trail read with a separate admin key  
**Status:** automated · suite `launcher-operator-blocks-and-reopens-local-connectors-without-restart`

**Then (acceptance criteria):**

1. connectors.local_servers | allow, deny | allow | Allows or blocks local addresses for all connectors. Takes effect immediately, without a restart." Troubleshooting: "Local address blocked on a self-hosted engine | connectors.local_servers is set to deny. | Set it to allow.

Harness: [`qa/exploratory/operator-blocks-and-reopens-local-connectors-without-restart/journey.mjs`](../../../qa/exploratory/operator-blocks-and-reopens-local-connectors-without-restart/journey.mjs)
