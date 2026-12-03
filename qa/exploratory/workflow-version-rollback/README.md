# Workflow version migration and rollback on v12.1.6

Run on managed Cloud Linux x86-64 from the repository root with Docker Compose,
Node, Python, jq, OpenSSL and the QA Playwright Chromium installation.

```sh
(cd qa && npm ci && npx playwright install chromium)
bash qa/exploratory/workflow-version-rollback/run.sh
```

The runner verifies the release manifests with the repository release public
key, checks the shipped CLI and Compose digests, checks the running engine
identity, and uses fresh loopback-only storage. The fixture is a local invoice
classification transform with no connectors. The same input changes from
`finance-review` under v1 to `standard` under v2.

A synthetic workspace administrator drafts via the public API and reviews
each manifest using a real Cockpit browser session. The test uses the
documented optimistic draft save, reads versions independently via CLI and
HTTP, and compares stored definitions directly. It closes a Cockpit version
panel before restoring, verifies that history is intact, then uses the real
Cockpit Restore action. A new execution and a fresh HTTP read confirm the
result of the restored version. The version panel has no separate confirmation
dialog in this release. Closing the panel exercises abandoning the action
before submitting it.

The existing catalog already covers individual restore mechanics as
`subkit/v12.1.6/5984f6d86f381b3a55bc` and
`subkit/v12.1.6/55334e3dcfc50e98a094`. This report measures the distinct
cross-surface author-to-operator goal that follows the business output across
approval, migration and restore. It does not create a second catalog entry
for either existing check.

[First workflow guide](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/reference/first-workflow.en.md) · [Restore guide](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/reference/onboard-an-app.en.md#roll-back-an-app) · [Workflow CLI definitions](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/subkit/src/commands/workflows.ts) · [Cockpit Versions](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/cockpit/src/features/workflows/ui/workflow-versions.tsx)
