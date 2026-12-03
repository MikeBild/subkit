# Reusable order workflow family

Run on managed Cloud Linux with Docker Compose, Chromium, Node.js, Python, OpenSSL and curl. From the repository root, set `QA_PLAYWRIGHT_MODULE` to the installed Playwright module entry point and run:

```sh
bash qa/exploratory/reusable-orders/run.sh /absolute/path/to/empty-evidence
```

Optional `QA_REUSE_ENGINE_BINARY` and `QA_REUSE_CLI_BINARY` select previously downloaded assets. Both must match the signed v12.1.6 manifest. The runner uses disposable PostgreSQL/S3 services, an offline model fixture, and loopback endpoints. The order receiver persists only named synthetic orders to separate files and reopens each on a new GET.

The North and South team workflows share one normalizer using the fixed-slug and typed input mapping of the released `delegated-triage-via-call` recipe. The release CLI publishes full definitions, with its optional draft preview suppressed to avoid counting preview effects. The isolated operator uses a real Cockpit browser session for approvals and the supported HTTP execution surface to pass the exact grant. Read-only SQL records the resulting workflow version and parent/child linkage.

The release catalog contains source-level call tests, including approval linkage and changed-child handling. This family checks the published runtime and a persisted business result. Each goal has its own receipt. The same setup, approvals and successful retry are controls within those goals.

[Workflow boundaries skill](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/skills/seeds/workflow-authoring-boundaries.md) · [Released call recipe](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/connectors/templates.json#L6525)
