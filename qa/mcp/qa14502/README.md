# QA-14502 mcp journeys

Launcher suite `launcher-qa14502-mcp` (`qa/journeys/catalog.json`):

- `persona-cli-mcp-reader`
- `usage-reconcile-effective-cache-savings-across-mcp-http-cli`
- `chat-first-19-standalone-promote-outside-an-approval-asks`

```sh
bun qa/runner/cli.ts run --target main --only persona-cli-mcp-reader
```

`local.sh` is the QA-14501 launcher shell: it starts a server-mode Engine from the release pin through
`qa/lib/launcher.sh` and prepares the signed Linux CLI of the subject. Without Docker it needs
`QA_EXTERNAL_DATABASE_URL` (the runner derives it from a loopback `DATABASE_URL`) and
`QA_EXTERNAL_OBJECT_STORAGE_*`; a missing or unreachable service writes a blocked receipt per selected journey and
exits 77.

`journey.mjs` bootstraps the workspace. The owner (workspace owner and operator) acts through the signed CLI behind
a recording loopback proxy, through MCP with two personal keys (one without an MCP scope for the default product
mode, one in the documented admin mode `mcp:admin`) and through a signed-in Cockpit session. A separately invited
administrator is the independent HTTP reader. Setup (bootstrap, keys, `server.public_base_url`, the invitation)
happens before `started`, so the Engine-log check (`qa/mcp/qa5/verify.py`) covers the judged cases only. One-time
key values, session cookies and approval links are withheld from every receipt.

`cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdicts (`judge`).
`ledger.mjs` writes the synthetic persisted usage ledger (two `llm_usage` rows of the owner) into the Engine's
database through `QA_DATABASE_URL`; it touches no other table.

1. CLI and MCP reader: the owner approves and runs a saved transform and a neighbouring workflow once each. The
   reader waits until the subject run is terminal. `executions get <id> --json` and `get_execution` (discovered in a
   product-mode MCP session) must both return the reader's execution ID, workflow ID and `succeeded`.
2. Cache savings: `tokens.prices` gets 10 USD input, 20 USD output and 2 USD cache read per million for a synthetic
   model; the ledger holds the cached call (100,000 input tokens, 50,000 of them cache reads, 20,000 output) on one
   day and the equal uncached control on the next. The reader's `GET /v1/stats/llm`, the owner's `stats llm --json`
   and `get_llm_usage` must all report 1.00 USD with 0.40 USD saved, and 1.40 USD without savings for the control,
   as the formula in `cases.mjs` gives.
3. Standalone promote: the owner creates a public connector (`auth_type: none`) in test (`dev`). `promote_connector`
   from the admin-mode MCP session must answer `needs_confirm` with a `tool_call_id` and an approval link, and the
   reader must still see the connector only in test. The signed-in owner opens the link and selects Allow once; the
   client resumes with `confirm_tool_call` as the envelope documents. The reader must then see the connector in
   production (`prod`), and the audit of the tool call must hold one `approval.granted` by the owner.
