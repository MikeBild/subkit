# MCP authorization boundaries

From the managed Linux Cloud checkout, run the signed release with the existing
isolated Engine and Cockpit fixture.

```sh
npm ci --prefix qa
QA_RELEASE_TAG=v12.1.6 QA_FIRST_PARTY_DIAGNOSTICS=1 \
  bash qa/task-budget/run.sh /path/to/empty-evidence mcp-boundaries
```

Use `QA_PLAYWRIGHT_MODULE` with the absolute module path when the managed worker
already supplies Playwright. Scope and credential tests call the published MCP
endpoint over Streamable HTTP. The OAuth test uses browser consent and PKCE. The
effect test uses the real clock and a loopback receiver and checks the authority
state through HTTP. The audit test matches separate authenticated calls by actor
and trace. Cockpit opens the exact persisted companion object or execution.

The existing runner verifies the signed assets and records Compose cleanup.
