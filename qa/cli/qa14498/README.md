# QA-14498 cli journeys

Launcher suite `launcher-qa14498-cli` (`qa/journeys/catalog.json`):

- `cli-vault-reveal-requires-confirmation-and-audits`
- `cli-workflow-result-prefers-declared-markdown-over-fallback`

```sh
bun qa/runner/cli.ts run --target main --only cli-vault-reveal-requires-confirmation-and-audits
bun qa/runner/cli.ts run --target main --only cli-workflow-result-prefers-declared-markdown-over-fallback
```

`local.sh` is the QA-14497 launcher shell: it starts a server-mode Engine from the release pin
through `qa/lib/launcher.sh` and prepares the signed Linux CLI of the subject
(`qa_launcher_prepare_cli`, version and digest checked). Without Docker it needs
`QA_EXTERNAL_DATABASE_URL` (the runner derives it from a loopback `DATABASE_URL`) and
`QA_EXTERNAL_OBJECT_STORAGE_*`; a missing or unreachable service writes a blocked receipt per
selected journey and exits 77.

`journey.mjs` bootstraps the workspace. The owner (an administrator) acts through the signed CLI with a
key of their own; the CLI talks to a loopback proxy that forwards to the Engine and claims every CLI
request in `attempt.json`. A separately invited administrator is the independent HTTP reader. Setup
(bootstrap, keys, the invitation) happens before `started`, so the Engine-log check
(`qa/mcp/qa5/verify.py`) covers the judged cases only. The synthetic Vault value, one-time key values,
invitation tokens and session cookies are withheld from every receipt.

`cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdict (`judge`):

1. `vault add` reads a synthetic value from stdin and must not print it; the reader's HTTP metadata
   names the `token` field and carries no value. `vault reveal` without `--yes` must exit non-zero,
   print no value and send no reveal request; item activity (`/v1/vault/{id}/activity`) and the audit
   log (`/v1/audit-log?action=vault.item.revealed`) stay without a reveal. `vault reveal --field token
   --yes` must print exactly the stored value through one `POST /v1/vault/{id}/reveal`; afterwards item
   activity lists exactly one reveal and the audit log holds exactly one entry for the item, the same
   event, recorded for the CLI caller and their API key, with success, stamped within the reveal.
2. The owner creates a workflow whose `output_schema` marks `summary` as `text/markdown` and whose
   `output_transform` also emits a `result_markdown` field, and approves it through the Cockpit session.
   `workflows run` must succeed and show both fields in its output; the reader then reopens
   `GET /v1/executions/{id}` and must read the declared multilingual `summary` as `result_markdown`,
   with `result_markdown_truncated` false (`reference-files-results-signals.en.md`, "Markdown result of
   a run"). `executions result --json` must show the same text.
