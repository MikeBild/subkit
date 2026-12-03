# Inbound webhook journeys on SubKit v12.1.6

Run on managed Cloud Linux x86-64 from the private QA repo root with Docker
Compose, Python, Node, jq, OpenSSL and the QA Playwright Chromium installation.

```sh
(cd qa && npm ci && npx playwright install chromium)
bash qa/exploratory/inbound-webhooks/run.sh
```

The runner creates a fresh loopback-only stack with release-pinned assets and
a synthetic workspace. A workspace admin signs in through Cockpit and grants
finite approval to the exact saved workflow version. The inbound handler's
`prod` environment is internal to this disposable stack. Both workflows
execute a local transform and return a routing decision as persisted Markdown.

A synthetic sender signs normal business payloads using the release's
Standard Webhooks contract. Each workflow's authored input schema defines
its required fields. A new execution GET after completion verifies event
ID, type, body, version, and semantic output. The execution inventory checks
that repeated IDs, inactive bindings and incomplete events add no runs.
The released binding API supports create with `active` and delete. The
control replaces the binding at the same slug and reads back its state.

Only synthetic business fields and allowlisted response metadata enter the
report. The runner never records a signing secret, signature or the raw
persisted inbound request headers.

[First workflow guide](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/reference/first-workflow.en.md) · [Released inbound API](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/routes/hooks-inbound.ts) · [Released delivery contract](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/tests/journeys/inbound-webhook-triggers-execution.journey.test.ts)
