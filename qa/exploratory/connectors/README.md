# Cloud connector operator regression

Run on managed ChatGPT Cloud Linux with Docker Compose, Node, Chromium,
OpenSSL, Python 3 and Playwright (`npm ci --prefix qa`). Execute
`bash qa/exploratory/connectors/run.sh`. Optional `QA_RELEASE_CACHE` selects a
release-asset cache. Optional `QA_RESULTS` selects the evidence directory.

The harness verifies the signed v12.1.6 manifest, the released CLI and Compose
hashes, the image ID and the running engine binary hash. A randomly named
Compose project uses the released production settings and loopback-published
ports. Two isolated synthetic HTTP receivers count requests independently.
The `/count` management read observes the event journal without incrementing it.
No external provider credentials are used. The engine's mock provider is used
for initial setup and no model operations are part of the case.

## Acceptance criteria

- The default strict egress policy denies private destinations. Checked create
  leaves no saved connector after the refused probe. CLI Test exits nonzero.
  Cockpit Test returns an unsuccessful probe. Both receiver journals stay at
  zero. Mark physical delivery, receiver failure and delivery recovery as
  blocked in this environment. [Egress resolution](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/connectors/egress-guard.ts) ·
  [Checked CLI create](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/subkit/src/commands/connector-save.ts)
- Metadata-only CLI create explicitly skips preflight using the released
  `--skip-checks` option. A rename preserves the saved endpoint. A file patch
  can change B and correct the probe path while preserving the connector ID.
  No receiver call is expected from a metadata save. [CLI contracts](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/subkit/src/commands/connectors.ts) ·
  [Patch check plan](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/subkit/src/commands/connector-save-model.ts)
- Cockpit persists a valid HTTPS address and name, reload shows both fields,
  Cancel discards changes and invalid address validation preserves saved state.
  A second save restores the earlier known configuration, which is independently
  verified over HTTP and in the reopened dialog. The reserved HTTPS fixture
  addresses serve as metadata values. No delivery to them is assumed.
  [Cockpit edit](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/cockpit/src/features/connectors/ui/connector-edit.tsx) ·
  [Cockpit field validation](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/cockpit/src/features/connectors/model/create-connector-model.ts)
- The v12.1.6 defect reproduction changes only the name of an existing HTTP
  connector. Cockpit rejects the unchanged address before issuing PATCH.
  The preceding CLI rename and independent state read are the control.
  The resulting row is classified as `confirmed-defect` when reproduced.

Evidence includes exact before/after receiver counts, persisted connector
state, sanitized logs, authenticated screenshots, harness CPU/RSS and container
PID 1 resource usage. Cleanup targets the generated project only.
