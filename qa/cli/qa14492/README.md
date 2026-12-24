# QA-14492 cli journeys

Launcher suite `launcher-qa14492-cli` (`qa/journeys/catalog.json`):

- `cli-revoke-one-key-during-continuous-calls`
- `cli-route-one-read-to-another-engine`
- `cli-run-saved-workflow-with-local-document-input`

```sh
bun qa/runner/cli.ts run --target main --only cli-revoke-one-key-during-continuous-calls
```

`local.sh` is the QA-14477 launcher shell: it starts a server-mode Engine from the release pin
through `qa/lib/launcher.sh` and prepares the signed Linux CLI of the subject
(`qa_launcher_prepare_cli`, version and digest checked). Without Docker it needs
`QA_EXTERNAL_DATABASE_URL` (the runner derives it from a loopback `DATABASE_URL`) and
`QA_EXTERNAL_OBJECT_STORAGE_*`; a missing or unreachable service writes a blocked receipt per
selected journey and exits 77.

`journey.mjs` bootstraps the workspace. The owner acts through the signed CLI with a key of their
own; the CLI talks to a loopback proxy that forwards to the Engine and claims every CLI request in
`attempt.json`. A separately invited administrator is the independent HTTP reader. Setup (bootstrap,
the reader's invitation, the loopback Egress setting) happens before `started`, so the Engine-log
check (`qa/mcp/qa5/verify.py`) covers the judged cases only. One-time key values, invitation tokens
and session cookies are withheld from every receipt.

`cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdict (`judge`):

1. The CLI issues two `workflow:read` keys. Each key polls `GET /v1/workflows` on its own persistent
   keep-alive connection (200). `apikeys revoke` retires the target key; the target's next two reads
   on the same retained socket must answer 401 while the sibling still answers 200, and the reader's
   key inventory shows the target revoked and the sibling active.
2. In a temporary HOME the CLI saves two profiles for two isolated simulated engines on loopback
   (`profile add`, `profile use primary`). Each simulated engine records every request it receives.
   After a control read, `health --json --profile secondary` must reach only the secondary engine and
   the next `health --json` in a new process only the primary engine, each with exit 0 and status ok.
   No Engine, account or provider is involved.
3. A saved workflow with one request step sends `multipart` parts `document` (`${input.document}`) and
   `marker` (`${input.marker}`) to a loopback receiver; its approval goes through the owner's Cockpit
   session. `workflows run --input '{"marker":"route-43"}' --input-file document=<local binary file>`
   must succeed: the reader reads the execution as succeeded with marker `route-43` and a file
   reference, and the receiver parses one multipart body whose `document` part has the SHA-256 of the
   local file and whose `marker` part is `route-43`.
