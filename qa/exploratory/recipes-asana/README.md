# Asana project selection and task handoff

Run on managed Cloud Linux from the QA root with Chromium, Docker Compose, Node, OpenSSL, jq and Playwright from `npm ci --prefix qa`.

```sh
QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}' \
  bash qa/exploratory/installed-cockpit-positive/run.sh .runtime/recipes-asana \
  "$PWD/qa/exploratory/recipes-asana/journey.mjs"
```

The runner verifies signed release assets and starts a disposable native Engine. It downloads the ten recipes from that Engine's catalog. Every recipe is installed as the product installs it: the declared connector placeholder is replaced by the saved Asana connector. Writes also fix the selected task ID and the specific payload before requesting a scoped grant. As a control, two recipes without a connector must be reported as `missing_binding`, refused at the start and never reach the provider. Original workflow inputs and changed request steps remain visible in the receipt. The replay uses the released public workflow HTTP API and Cockpit sessions.

The isolated provider double models the exercised REST operations and records request, response, credential presence and matched identity. The fixture administrator swaps the synthetic backing credential as an explicit control when the ordinary collaborator takes over. A journey that stops early names the step and the error on every goal it did not reach. Direct provider reads verify state and comment authorship after the product runs. They make zero changes. Neither live Asana accounts nor OAuth are exercised.

[Signed Asana catalog](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/connectors/templates.json)
