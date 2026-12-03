# Knowledge and Intake

Run this manual cohort in the managed Linux environment. Pass a pushed
reservation and a fresh evidence directory to the existing signed-release launcher.

```sh
QA_INTAKE_RESERVATION="$(realpath reports/runs/<run>/reservation.json)" \
QA_RELEASE_TAG=v12.1.6 QA_FIRST_PARTY_DIAGNOSTICS=1 \
  bash qa/task-budget/run.sh /path/to/empty/evidence knowledge-intake
```

The launcher verifies the release and engine, downloads the signed Linux CLI,
starts a disposable Compose project and removes its containers, volumes and
networks. The journey uses the Engine's built-in model mock, synthetic captures,
fresh Cockpit contexts and separate member credentials for readback. Consult
`result.json` for the per-goal verdicts and `teardown.json` for cleanup.

The default mock echoes a question. A withdrawal test requires a
source-dependent answer before withdrawal and a retained-source answer after
withdrawal. The echo yields an inconclusive result for that goal.
