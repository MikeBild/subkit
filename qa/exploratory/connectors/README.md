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

- An administrator may connect a service on the local network. The checked
  create, CLI Test and Cockpit Test reach the receiver over HTTP, and the
  receiver journals confirm each call. A failing probe path makes CLI Test
  exit nonzero; the corrected path makes Cockpit Test succeed.
  [Egress rules](../../../apps/engine/src/connectors/egress-guard.ts)
- A CLI rename preserves the saved endpoint. A file patch changes the address
  to B and corrects the probe path while preserving the connector ID. A
  metadata save calls no receiver.
- Cockpit persists a valid HTTPS address and name, reload shows both fields,
  Cancel discards changes and invalid address validation preserves saved state.
  A second save restores the earlier known configuration, which is independently
  verified over HTTP and in the reopened dialog. The reserved HTTPS fixture
  addresses serve as metadata values. No delivery to them is assumed.
  [Cockpit edit](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/cockpit/src/features/connectors/ui/connector-edit.tsx) ·
  [Cockpit field validation](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/cockpit/src/features/connectors/model/create-connector-model.ts)
- Cockpit renames an existing HTTP connector without changing its address. One
  PATCH saves the new name, and an independent read confirms it. If the dialog
  refuses the unchanged address instead, the row is a `confirmed-defect`.

Evidence includes exact before/after receiver counts, persisted connector
state, sanitized logs, authenticated screenshots, harness CPU/RSS and container
PID 1 resource usage. Cleanup targets the generated project only.
