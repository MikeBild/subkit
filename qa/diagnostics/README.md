# Optional Upraft diagnostics

Run on the managed Cloud Linux host with Node.js and a Codex CLI that has an authenticated Upraft MCP server configured. Select the connected server from `codex mcp list` and the Upraft app ID from the deployment under investigation.

```bash
QA_UPRAFT_MCP_SERVER=upraft QA_UPRAFT_APP_ID=capp_example \
  node qa/diagnostics/upraft.mjs 2026-11-23T16:00:00Z 2026-11-23T16:10:00Z
```

The adapter uses the Codex app-server connection and the read-only operation `containers.app_logs.list`. It returns a summary for at most 100 logs, with deployment IDs, trace IDs and pagination status. Raw log text and credentials are omitted. A connection or operation failure exits nonzero. These observations describe the remote deployment and stay separate from product-test outcomes. The standard Cloud QA runner continues to use filtered Compose logs independently.

Run the hosted contract and log-redaction tests with `node --test qa/diagnostics/*.test.mjs`. These tests use a synthetic MCP response. A live diagnosis requires an authenticated Upraft connection.
