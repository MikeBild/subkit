# Caller budget QA on released Linux

From the repository root on managed ChatGPT Cloud Linux, run:

```sh
QA_PLAYWRIGHT_MODULE=/absolute/path/to/playwright/index.mjs \
  bash qa/exploratory/caller-budget/run.sh /absolute/path/to/empty-output-dir
```

The runner requires Docker Compose, Node.js, Chromium, Python, OpenSSL and curl. An optional `QA_BUDGET_ENGINE_BINARY` can point to a previously downloaded binary. The runner always checks it against the verified signed v12.1.6 release manifest.

Two synthetic app members obtain normal ES256 access tokens from a disposable localhost issuer. A separate admin approves a workflow whose only external step goes to a bounded localhost meter. The app uses the configured Test environment. The engine binds to loopback. No real provider credentials, traffic or settings are involved. PostgreSQL observations use a read-only transaction in the owned project. They expose synthetic unit names and per-snapshot principal ranks, never user or tenant identifiers. The browser is used for the operator's authenticated approval session.

The run captures API statuses, caller budget readbacks, terminal workflow results, execution counts and provider invocation counts. It verifies the new-unit daily hold and recovery after the operator saves and approves a higher limit on the same workflow. Caller isolation, idempotent replay and the per-unit call cap have separate receipts. Setup and observer failures interrupt the run and do not establish product defects.

The runner deletes its own temporary directory and Compose project, including its test volumes. It records residual project resources and leaves the selected evidence directory for review.

[Released caller budget contract](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/reference/product-bearer-tokens-and-caller-budgets.en.md) · [Released onboarding and approval flow](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/reference/onboard-an-app.en.md) · [Released workflow update surface](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/reference/http-api.en.md)
