# operator-blocks-and-reopens-local-connectors-without-restart

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Shut all connectors off from local services at once, and open them again, without restarting the engine, with both changes on record.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses. Synthetic operator in an isolated test workspace; no pre-existing consent for fixture connectors.  
**When:** First assert HTTP 409 approval_required (Egress) with zero fixture deliveries; the synthetic operator uses its administrator session to authorize only the fixture connector operations. Connect a local HTTP service (http://localhost:<port>) and reach it; PUT /v1/settings/connectors.local_servers {"value":"deny"}; probe and call; PUT ... {"value":"allow"}; probe and call; a separate workspace admin reads GET /v1/audit-log?action=settings.changed&resource_id=connectors.local_servers. Remove exactly the fixture grants and connectors in finally; read back preserved unrelated rules. Record this case ID, driver SHA and release version in its Linux result.  
**Read back through:** Engine HTTP API with the operator's API key; loopback fixture service; audit trail read with a separate admin key  
**Status:** automated · suite `launcher-operator-blocks-and-reopens-local-connectors-without-restart`

**Then (acceptance criteria):**

1. connectors.local_servers | allow, deny | allow | Allows or blocks local addresses for all connectors. Takes effect immediately, without a restart." Troubleshooting: "Local address blocked on a self-hosted engine | connectors.local_servers is set to deny. | Set it to allow.
2. Before deny and after allow, independent probe and call windows each contain exactly the expected GET; deny delivers nothing and the separate audit reader sees both setting changes.
3. Before consent the full connector call returns HTTP 409 approval_required with reason class egress and the independent fixture receives nothing.
4. The synthetic operator grants Egress only for the fixture connector and explicit operations; no product authorization policy is changed.
5. Cleanup removes only test-owned grants and connectors, preserves unrelated rules by readback, and runs on failures too.
6. The regular Linux result retains this case ID, its own verdict, driver SHA and release version; another journey receipt is not evidence.

Harness: [`qa/exploratory/operator-blocks-and-reopens-local-connectors-without-restart/journey.mjs`](../../../qa/exploratory/operator-blocks-and-reopens-local-connectors-without-restart/journey.mjs)
