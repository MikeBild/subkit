# operator-reaches-local-graphql-and-mcp-servers

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Connect a GraphQL API and an MCP server that run on the same computer, without sign-in, and use them.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses. Synthetic operator in an isolated test workspace; no pre-existing consent for fixture connectors.  
**When:** First assert HTTP 409 approval_required (Egress) with zero fixture deliveries; the synthetic operator uses its administrator session to authorize only the fixture connector operations. POST /v1/connectors driver graphql (auth_type none, base_url http://[::1]:<port>/qa/<marker>/graphql), POST /v1/connectors/{id}/test, POST /v1/connectors/{id}/call with a query; POST /v1/connectors driver mcp (auth_type none, base_url http://localhost:<port>/qa/<marker>/mcp), POST /v1/connectors/{id}/test, POST /v1/connectors/{id}/mcp/inspect. The services log what they receive. Remove exactly the fixture grants and connectors in finally; read back preserved unrelated rules. Record this case ID, driver SHA and release version in its Linux result.  
**Read back through:** Engine HTTP API with the operator's API key; loopback GraphQL and MCP fixture services on the same host  
**Status:** automated · suite `launcher-operator-reaches-local-graphql-and-mcp-servers`

**Then (acceptance criteria):**

1. GraphQL probe and consented marked query independently reach the IPv6 fixture; MCP probe and inspection each show their own handshake and tools/list with the expected tool.
2. Before consent the full connector call returns HTTP 409 approval_required with reason class egress and the independent fixture receives nothing.
3. The synthetic operator grants Egress only for the fixture connector and explicit operations; no product authorization policy is changed.
4. Cleanup removes only test-owned grants and connectors, preserves unrelated rules by readback, and runs on failures too.
5. The regular Linux result retains this case ID, its own verdict, driver SHA and release version; another journey receipt is not evidence.

Harness: [`qa/exploratory/operator-reaches-local-graphql-and-mcp-servers/journey.mjs`](../../../qa/exploratory/operator-reaches-local-graphql-and-mcp-servers/journey.mjs)
