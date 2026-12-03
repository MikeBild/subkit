# operator-reaches-local-graphql-and-mcp-servers

MCP journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Connect a GraphQL API and an MCP server that run on the same computer, without sign-in, and use them.  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** POST /v1/connectors driver graphql (auth_type none, base_url http://[::1]:<port>/qa/<marker>/graphql), POST /v1/connectors/{id}/test, POST /v1/connectors/{id}/call with a query; POST /v1/connectors driver mcp (auth_type none, base_url http://localhost:<port>/qa/<marker>/mcp), POST /v1/connectors/{id}/test, POST /v1/connectors/{id}/mcp/inspect. The services log what they receive.  
**Read back through:** Engine HTTP API with the operator's API key; loopback GraphQL and MCP fixture services on the same host  
**Status:** automated · suite `launcher-operator-reaches-local-graphql-and-mcp-servers`

**Then (acceptance criteria):**

1. None

Harness: [`qa/exploratory/operator-reaches-local-graphql-and-mcp-servers/journey.mjs`](../../../qa/exploratory/operator-reaches-local-graphql-and-mcp-servers/journey.mjs)
