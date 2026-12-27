# QA-14496 mcp journeys

Launcher suite `launcher-qa14496-mcp` (`qa/journeys/catalog.json`):

- `mcp-integration-audit-finds-http-edit-by-trace`
- `mcp-integration-audit-isolates-subscription-resource`

```sh
bun qa/runner/cli.ts run --target main --only mcp-integration-audit-finds-http-edit-by-trace
```

`local.sh` starts one server-mode Engine from the release pin through `qa/lib/launcher.sh`.
Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner derives it from a loopback
`DATABASE_URL`) and `QA_EXTERNAL_OBJECT_STORAGE_*`; a missing or unreachable dependency writes a
blocked verdict per selected journey and exits 77.

`journey.mjs` creates the people (the MCP caller, an independent HTTP reader and two editors who
write the subscription fixtures; all with the `admin` role, because the built-in `member` role has
no `audit:read`) and writes one observation per journey; it records the `x-trace-id` the Engine
publishes for each subscription edit. `cases.mjs` holds the criteria and the pure verdicts. The
Engine-log check is `qa/mcp/qa5/verify.py`: every HTTP call the journey claims must be in the Engine
log, and no unclaimed call may appear.
