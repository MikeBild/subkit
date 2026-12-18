# HTTP conflict and crash recovery

Run any case using the current signed main subject:

```sh
bun qa/runner/cli.ts run --target main --only api-caller-keeps-active-turn-after-second-key-conflict
bun qa/runner/cli.ts run --target main --only api-caller-replays-accepted-execution-after-lost-response-and-engine-crash
bun qa/runner/cli.ts run --target main --only api-caller-reuses-budgeted-unit-after-cancellation-request
```

Each suite starts its own signed Engine, Compose PostgreSQL and S3 fixture.
Docker with Compose, Chromium and Playwright are prerequisites. Without Docker,
the factory job writes a blocked receipt and exits 77. Full behavior must be
verified on the Docker runner; a blocked run is not evidence that SubKit passes.

The first driver withholds the provider response while testing the conflicting
key and replay. The second drops the accepted HTTP response, observes the write
at an independent receiver, kills the Engine with SIGKILL and waits for a new
boot before replaying. The third (`operator-caller-unit-after-cancel`) keeps the
original provider response withheld, expects HTTP 409 `turn_busy` for a second
key, requests cancellation and submits a fresh key for the same unit; the gated
provider must log exactly two requests. All retain execution-history and result
assertions.

Evidence is stored in a fresh directory named after the journey ID. The suite
root contains spec-results.json, release.json and teardown.json; the child
contains the provider/receiver observations, HTTP log correlation and screenshot.
Failures retain expected and actual observations. Incomplete evidence cannot pass.
