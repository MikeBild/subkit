# Multi-user Cockpit workflow design and review

A fresh synthetic author and administrator review a workflow in separate Cockpit sessions. The released guide documents inspecting operations and targets, applying without granting runs, and separately approving and deliberately starting a saved version.

- The creator changes an inert GET target while the reviewer has a review open. Capture what the open view shows and reopen it to assert the new target against the version's independent API manifest. The guide leaves automatic updates to an already open dialog unspecified. The review fixture never runs.
- Apply a draft without granting authority. Reopen it and independently check that its version is current and that it has no authority or execution.
- Pick the verified draft among similarly named inactive workflows, approve only that draft through the visible UI, then deliberately start it. Independently verify the workflow, version, runner, output marker and inactive sibling.

The two fixtures in the last journey are independently authored because the tagged Cockpit exposes no clone action. Environment, stale-digest handling, grant audits and rollback are covered by other cases. The fixture connector uses a reserved test domain and performs no requests.

[First workflow and approval contract](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/first-workflow.en.md#L39-L115)

Run on managed Linux with Docker Compose, Chromium, OpenSSL, jq and Playwright installed with `npm ci --prefix qa`:

```sh
export QA_RELEASE='{"release_id":455339059,"tag":"v12.1.6","product_commit":"f42b9ea4e25ea0922a51940aac8b40a023ce3231","published_at":"2026-11-23T11:57:14Z"}'
export QA_PLAYWRIGHT_MODULE="$PWD/qa/node_modules/playwright/index.mjs"
bash qa/exploratory/installed-cockpit-positive/run.sh \
  "$PWD/.runtime/multi-user-workflow-design-$(date -u +%Y%m%dT%H%M%SZ)" \
  "$PWD/qa/exploratory/multi-user-workflow-design/journey.mjs"
```
