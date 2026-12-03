# Cockpit workflow history regression

Run on managed Cloud Linux using Docker Compose, Node, OpenSSL, Python and
Chromium. From the repository root install the Playwright dependency with
`npm ci --prefix qa`, then run
`QA_CHROMIUM_EXECUTABLE=/usr/bin/chromium bash qa/exploratory/workflow-history/run.sh`.
Use an existing Playwright installation via `QA_PLAYWRIGHT_MODULE` (an
absolute JavaScript module path) and published assets via `QA_RELEASE_CACHE`.

The scenario verifies the signed v12.1.6 artifacts and running engine binary
and image IDs. A fresh workspace contains two workflows with only local
JavaScript transforms. A synthetic Cockpit operator grants approval by the
public authority endpoint using a signed-in browser session. Input selects
known output or a deterministic exception. Three runs start through the
public API and one through the released Linux CLI. There are no provider or
external connector calls.

The executable records independent case verdicts, exact workflow/version/run
IDs, public API readbacks and browser screenshots. Acceptance criteria are
embedded per case and cover workflow, result, source, search and start-time
narrowing, persisted navigation, direct links, failure details, audit linking,
and rerun lineage with unchanged original evidence. The runner destroys only
its generated Compose project.

The release docs describe reading the run result, its steps and audit trail.
The released Cockpit filter and link sources specify the available URL
filters and deep links. The released run page exposes rerun and audit.
The inspected run page, history list and first-workflow guide offer no
workflow run-history export or side-by-side run comparison. Audit navigation
is the additional supported inspection case in this shard.

[Run result and audit documentation](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/http/reference/first-workflow.en.md) ·
[History filters](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/cockpit/src/features/runs/model/runs-filter.ts) ·
[Workflow history](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/cockpit/src/features/workflows/ui/workflow-runs.tsx) ·
[Run page](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/cockpit/src/pages/run-page.tsx) ·
[Workflow execution rerun contract](https://github.com/MikeBild/subkit/blob/v12.1.6/apps/engine/src/tests/journeys/execution-rerun.journey.test.ts)
