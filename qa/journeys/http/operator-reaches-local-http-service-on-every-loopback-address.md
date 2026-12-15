# operator-reaches-local-http-service-on-every-loopback-address

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Connect an HTTP service that runs on the same computer, under every local address form, without a tunnel and without sign-in.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** For localhost, 127.0.0.2 and [::1]: POST /v1/connectors (driver http, auth_type none, base_url on that address), POST /v1/connectors/{id}/test, POST /v1/connectors/{id}/call (GET a marked path). The services log the requests they receive. Before consent, require HTTP 409 approval_required with details.reason.class egress and no full-call delivery. Use the administrator session to allow Egress only for the fixture connector and marked GET action, retry the same API-key call, then remove only the fixture grant while preserving intervening administrator edits and delete the connector.  
**Read back through:** Engine HTTP API with the operator's API key; loopback fixture services on the same host  
**Status:** automated · suite `launcher-operator-reaches-local-http-service-on-every-loopback-address`

**Then (acceptance criteria):**

1. Every connector type can use one: HTTP, GraphQL, S3, SFTP, PostgreSQL and MCP." Local hosts: "localhost", "every other address that starts with 127.", "[::1]". "Both http:// and https:// work, with any port". "Local services start without sign-in." Default "connectors.local_servers | allow".
2. Before consent each full API-key call returns HTTP 409 approval_required with details.reason.class egress and no receiver delivery. After an administrator authorizes only the marked fixture action, the same request returns the full response and the independent receiver log contains exactly its marked GET. Remove only the fixture grant, preserve intervening administrator rules, and delete fixture connectors; preserve separate QA driver revision and pinned release provenance.

Harness: [`qa/exploratory/operator-reaches-local-http-service-on-every-loopback-address/journey.mjs`](../../../qa/exploratory/operator-reaches-local-http-service-on-every-loopback-address/journey.mjs)
