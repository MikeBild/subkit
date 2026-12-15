# CLI workflow abort journeys

The `cli-workflow-abort` receipt suite runs the two abort cases in `abort.mjs`
through the signed CLI. `journey.mjs` supplies synthetic workflows, browser
approval and independent HTTP readback; the loopback receiver records dispatch.
The original exploratory batches reuse the same case functions.

Run either registered journey with:

```sh
bun qa/runner/cli.ts run --target main --only cli-abort-running-workflow-retains-completed-checkpoint
bun qa/runner/cli.ts run --target main --only cli-abort-terminal-run-preserves-final-output
```

Receipt suites execute all their cases; the runner reports the requested case.
`abort.sh` delegates signature checks and isolated storage/engine teardown to
`qa/exploratory/installed-cockpit-positive/run.sh`. It uses the runner's resolved
subject, Compose project, ports and browser paths. Each runner invocation assigns
a distinct Compose project. The signed binary version is compared with the
resolved subject version; revision tags and signature/digest checks remain intact.
The shared launcher explicitly enables mock responses for its synthetic production
fixture; the separate OpenAI fixture branch retains its own provider configuration.
No installed product is used.

The running case holds an outbound request, aborts through the CLI, releases the
receiver, then reads execution state and steps through HTTP. It checks that the
completed checkpoint retains its pre-abort output and succeeded status, requires
the held step to be aborted, and observes no follow-on dispatch over
600 ms after the CLI finishes. The terminal case reads status, final report and
finish time before and after the abort attempt. It requires a successfully launched
CLI to refuse the finished run and rejects abort-success text even alongside a
nonzero exit and other diagnostics.

Each case writes a named JSON evidence file and a verdict in `spec-results.json`.
Assertions produce failed verdicts with expected and actual observations.
Unavailable Docker Compose exits 77 with blocked receipts and a no-start teardown
receipt. The runner retains only blocked diagnostics from exit-77 receipt suites;
that exit cannot establish a product pass or failure.

Tests under `qa/runner/cli-abort*` exercise both case functions with deterministic
HTTP/CLI responses, lost checkpoints, extra dispatch, changed output, false abort
confirmation, selection and unavailable Docker. Live product verdicts still
require the Docker-capable journey runner.
