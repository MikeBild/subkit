# QA-14508 notification destination http journey

Launcher suite `launcher-qa14508-http-notifications` (`qa/journeys/catalog.json`):

- `engine-http-channel-protects-destination-with-rule`

```sh
bun qa/runner/cli.ts run --target main --only engine-http-channel-protects-destination-with-rule
```

`local.sh` starts a local-workspace Engine from the release pin through `qa/lib/launcher.sh` (filesystem object
storage). Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner derives it from a loopback
`DATABASE_URL`); a missing or unreachable database writes a blocked receipt and exits 77. The Engine-log check
runs through `qa/mcp/qa5/verify.py`.

`journey.mjs` opens the workspace owner's session with the launcher's one-time launch secret and invites two
independent members, each with an API key of their own: the operator, who manages the destination and its rule,
and the reader, who reopens every result. Setup happens before `started`, so the Engine-log check covers the
judged case only. The launch secret, invitation tokens, session cookie and key values are withheld from every
receipt.

`cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdict (`judge`).

1. **Protected destination.** The operator creates a Slack destination and a rule that targets it. Deleting the
   destination must answer `409` (OpenAPI: "Channel still targeted by notification rules"), and the reader's
   lists must still show the destination and the rule unchanged. After the operator deletes the rule, the reader
   no longer finds the rule but still finds the destination; deleting the destination then answers `200` with
   `deleted: true`, and the reader no longer finds it.
