# QA-14490 mcp journeys

Launcher suite `launcher-qa14490-mcp` (`qa/journeys/catalog.json`):

- `mcp-file-picker-counts-multibyte-content-bytes`
- `mcp-file-picker-presents-upload-media-type`
- `mcp-file-resource-read-records-client-source`

```sh
bun qa/runner/cli.ts run --target main --only mcp-file-resource-read-records-client-source
```

`local.sh` starts one server-mode Engine from the release pin through `qa/lib/launcher.sh`.
Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner derives it from a loopback
`DATABASE_URL`) and `QA_EXTERNAL_OBJECT_STORAGE_*`; a missing or unreachable dependency writes a
blocked verdict per selected journey and exits 77.

`journey.mjs` creates the people (owner as fixture writer, the MCP member, an independent HTTP
member reader and an auditor for the audit log), allows workspace egress so files may be read,
and writes one observation per journey; `cases.mjs` holds the criteria and the pure verdicts.
The Engine-log check is `qa/mcp/qa5/verify.py`: every HTTP call the journey claims must be in
the Engine log, and no unclaimed call may appear.
