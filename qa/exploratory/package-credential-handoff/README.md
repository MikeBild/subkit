# Portable workflow credential handoff

Run on managed Cloud Linux with Docker Compose, Node.js, Python, OpenSSL, Chromium and jq. Set `QA_PLAYWRIGHT_MODULE` to the installed Playwright module and run from the repository root.

```sh
bash qa/exploratory/package-credential-handoff/run.sh /absolute/path/to/empty-evidence
```

The runner verifies the signed v12.1.6 release manifest and runs the released engine binary twice with separate PostgreSQL and object storage projects. Optional `QA_PORTABILITY_ENGINE_BINARY` and `QA_PORTABILITY_CLI_BINARY` select cached assets, which still must match their signed digests. Both engines and the synthetic receiver bind to loopback. The receiver records whether a credential matches without retaining its value.

A source operator exports one authored workflow and its dependency. A newly bootstrapped destination operator imports the package, checks that the dependency was recreated without credentials, and confirms the draft cannot run live. The operator binds a distinct destination receiver, sets the local credential, explicitly activates and grants the reviewed draft, then starts one run. The independent receiver and HTTP execution readback verify the result. No live services are involved.

This covers destination credential repair and the handoff from inert import to a reviewed business execution. Previously verified ZIP selection, same-package reimport, conflict resolution, file portability and version rollback remain existing coverage.

[Released package instructions](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/reference/use-the-subkit-cli-on-your-machine.en.md#move-work-between-engines)
