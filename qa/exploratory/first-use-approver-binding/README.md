# First-use approval nomination before the teammate joins

Run on managed Cloud Linux with Docker Compose, Chromium, OpenSSL, jq and the QA Playwright dependency installed with `npm ci --prefix qa`.

```sh
QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}' \
  bash qa/exploratory/installed-cockpit-positive/run.sh .runtime/first-use-approver-binding \
  "$PWD/qa/exploratory/first-use-approver-binding/journey.mjs"
```

A fresh ordinary member saves **Someone else on the team** for a synthetic address absent from the workspace. The administrator separately creates the invitation in People. The nominee redeems using the released HTTP API and signs in with a fresh Chromium context. Setup, People and Audit readbacks measure automatic binding without a second member save. A new unapproved inert workflow and schedule give rise to a genuine approval. The requester and nominee each open Cockpit Overview. Their visible cards and independent Attention API rows identify the same approval and the nominated recipient. CLI notification inbox observations are recorded separately from the Overview cards. The loopback fixture uses no external mail, push service or AI calls.

Read the individual statuses in `result.json`. A measured product mismatch is recorded as failed even when the runner successfully collects evidence and cleans up.

The second path is a repeat control for existing **Not now** and personal task-environment coverage. It exercises two separate ordinary members and independently reads the recommended notification preference and saved task environment.

Set `QA_FIRST_USE_REMEDIATION=1` to replay the connector-free failure and correct the saved task through Cockpit before any run. Add `QA_FIRST_USE_TEST_SINK=1` to bind an inert Test workflow that makes one read against the managed loopback provider fixture, then start the corrected task explicitly. The fixture records Test and Live paths independently. The default deployment may block the loopback request. For the separate disposable delivery control, `QA_FIRST_USE_SINK_EGRESS=permissive` uses the released self-hosted setting. Only the managed fixture receives connector requests. Keep that control distinct from default deployment behavior.

[Released first-use guide](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/set-subkit-up-for-yourself.en.md) · [Earlier first-use settings coverage](../first-time-settings/) · [Existing delegate eligibility regression](../approval-delegate-loss/)
