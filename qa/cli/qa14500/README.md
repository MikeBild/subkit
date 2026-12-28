# QA-14500 cli journeys

Launcher suite `launcher-qa14500-cli` (`qa/journeys/catalog.json`):

- `connector-cli-maintain-saved-metadata`
- `engine-installer-linux-pin-matches-signed-cli-version`
- `execution-draft-run-leaves-saved-workflow-inventory-untouched`
- `execution-history-preserves-original-start-channel`

```sh
bun qa/runner/cli.ts run --target main --only <journey id>
bun qa/runner/cli.ts run --target main --only launcher-qa14500-cli
```

`local.sh` is the QA-14501 launcher shell: PostgreSQL and object-storage readiness (a missing or unreachable
service writes a blocked receipt and exits 77), the release pin, teardown through `qa/lib/launcher.sh` and the
Engine-log check through `qa/mcp/qa5/verify.py`. Before the Engine starts it downloads the signed Linux CLI of
the subject (`qa_launcher_prepare_cli`, version and digest checked), verifies the signature of the subject's
`SHA256SUMS` and configures the Engine with a CLI bundle made of that manifest, its signature and the verified
CLI (`QA_ENGINE_BINARIES_DIR`, passed to the Engine as `SUBKIT_BINARIES_DIR`).

`journey.mjs` bootstraps a server-mode workspace. The owner (an administrator: connector administrator and
workflow operator) acts through the signed CLI with a key of their own; the CLI talks to a loopback proxy that
forwards to the Engine and claims every CLI request in `attempt.json`. A separately invited administrator is the
independent reader, over HTTP and through the CLI with their own key. Setup (bootstrap, keys, the invitation)
happens before `started`, so the Engine-log check covers the judged cases only. The Engine does not log
`/health`; the installer journey's read of it is kept apart in `liveness`. One-time key values, invitation
tokens and session cookies are withheld from every receipt.

`cases.mjs` holds the steps (`exercise`, I/O through injected ports) and the pure verdicts (`judge`).

1. **Connector metadata.** A checked `connectors create --file` of a private target must be refused (the
   server-mode egress policy allows no delivery) and save nothing. `connectors create --file --skip-checks`
   saves target A with check path `/status`; `patch --name`, `patch --file {base_url: B}` and
   `patch --file {config: {probe_endpoint: … /check}}` follow. After every step the reader reads the
   connector with `connectors get`: each step must change exactly its own field, and slug, driver, auth type,
   environment, description, probe method and expected status must stay as created. The reader's final
   HTTP read (`GET /v1/connectors/{id}`) must show the same.
2. **Linux installer.** `GET /install` (OpenAPI: "pinned to this engine's version. When the engine image
   bundles the CLI, the script downloads from this engine's /install files") must be a shell script whose
   `SUBKIT_VERSION` defaults to the serving release (`GET /health`, equal to the pinned release) and whose
   `SUBKIT_DOWNLOAD_URL` defaults to the Engine's own `/install`. `GET /install/SHA256SUMS` must equal the
   signed manifest, `GET /install/subkit-linux-x64` must have the verified CLI's digest, and the verified
   CLI's `--version` must report the pinned version.
3. **Draft run.** `workflows run --draft <file> --name <label> --environment dev` must answer `succeeded`
   with the draft's output. The reader reopens the execution over HTTP (`succeeded`, no `workflow_id`,
   `request_source` `cli`) and the CLI through `executions get --json`. The reader's saved inventory
   (`GET /v1/workflows`) must keep the same IDs, and neither the draft's name nor its slug may find a workflow.
4. **Start channel.** The owner starts one run of an approved workflow over HTTP (`POST /v1/executions`) and
   one with `workflows run`, plus one run of a neighbouring workflow. The reader's
   `GET /v1/executions?workflow_id=` must return both runs of the workflow, `&request_source=cli` only the CLI
   run and `&request_source=api` only the HTTP run; each run reopens with its original channel. The reader's
   own `executions list --source cli|api --json` must separate the runs the same way.
