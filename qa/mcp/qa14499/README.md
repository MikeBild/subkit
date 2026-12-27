# QA-14499 mcp journeys

Launcher suite `launcher-qa14499-mcp` (`qa/journeys/catalog.json`):

- `mcp-operator-invoke-and-verify-execution`
- `mcp-operator-verify-pending-knowledge-change`

```sh
bun qa/runner/cli.ts run --target main --only mcp-operator-invoke-and-verify-execution
```

`local.sh` starts one server-mode Engine from the release pin through `qa/lib/launcher.sh`.
Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner derives it from a loopback
`DATABASE_URL`) and `QA_EXTERNAL_OBJECT_STORAGE_*`; a missing or unreachable dependency writes a
blocked verdict per selected journey and exits 77.

`journey.mjs` creates the people: the bootstrap owner writes the fixtures and grants the workflow's
execution authority in a signed-in browser session; the MCP operator is a separate administrator
with two user-owned keys, one in the documented admin mode (scope `mcp:admin`) for the journey and
one without an MCP scope for the product-mode discovery the journeys compare against; the
independent HTTP reader is a third person. `cases.mjs` holds the criteria and the pure verdicts.
Runtime settings apply on the Engine's config tick, so after setting `server.public_base_url` the
journey polls `/.well-known/oauth-protected-resource` until it names the Engine's own `/mcp` address
before it opens any MCP session; otherwise confirmation envelopes can lack their approval link.
The approval link of a confirmation envelope is recorded only as present, never written out, and no
rename is ever approved. The Engine-log check is `qa/mcp/qa5/verify.py`: every HTTP call the
journey claims must be in the Engine log, and the log must name exactly the executions the MCP call
started.
