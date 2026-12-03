# Released CLI support regression

Run from a disposable managed Linux worker with Docker, Node, Python, GitHub CLI and OpenSSL. The launcher resolves and verifies v12.1.6, checks the running image against the release config digest, bootstraps a synthetic workspace, and removes only its own Compose resources and credentials.

```sh
QA_RUN_PARENT=/path/to/scratch bash qa/exploratory/cli-support/run.sh
```

The defaults bind the engine and database to local ports 39075 and 35475. Override with `SUBKIT_HOST_PORT` and `SUBKIT_DB_PORT` when needed. The runner reports its unique scratch directory. `support-cases.json` contains separate expected and observed outcomes, and the process exits 1 when a product assertion fails. The regression compares the signed CLI's status, doctor, diagnostics and filtered logs to independent HTTP probes. It temporarily sets a missing summarizer credential condition in the fixture and restores the original setting in a `finally` block. It never invokes the model.

`support-handoff.json` is an offline QA assembly of allowlisted CLI diagnostics and incident metadata. The signed CLI exposes JSON diagnostics and log output. Its command roster does not advertise a dedicated support-bundle export. The harness saves no raw log payloads, hashes no user secrets, and sends no support data.
