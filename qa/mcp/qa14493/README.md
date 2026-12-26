# QA-14493 mcp journeys

Launcher suite `launcher-qa14493-mcp` (`qa/journeys/catalog.json`):

- `mcp-health-resource-matches-independent-operator-digest`
- `mcp-integration-audit-compares-editors-by-actor`
- `mcp-integration-audit-excludes-entry-at-time-upper-bound`

```sh
bun qa/runner/cli.ts run --target main --only mcp-integration-audit-compares-editors-by-actor
```

`local.sh` starts one server-mode Engine from the release pin through `qa/lib/launcher.sh`.
Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner derives it from a loopback
`DATABASE_URL`) and `QA_EXTERNAL_OBJECT_STORAGE_*`; a missing or unreachable dependency writes a
blocked verdict per selected journey and exits 77.

`journey.mjs` creates the people (the MCP caller, an independent HTTP reader and two editors who
write the fixtures; all with the `admin` role, because the built-in `member` role has neither
`stats:read` nor `audit:read`) and writes one observation per journey; `cases.mjs` holds the
criteria and the pure verdicts. The Engine-log check is `qa/mcp/qa5/verify.py`: every HTTP call
the journey claims must be in the Engine log, and no unclaimed call may appear.
