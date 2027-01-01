# End-user journeys

Every journey is one user goal on a shipped surface of SubKit: Desktop, CLI, Web Clipper, MCP, HTTP or Cockpit. The specs live in [`journeys/`](journeys/README.md), the harnesses next to them under `qa/`, the runner in [`runner/`](runner/README.md).

```mermaid
flowchart LR
  D["SubKit Cloud<br/>daily + release.published"] -->|workflow_dispatch| W["journeys.yml"]
  DR["desktop-release<br/>completed"] -->|workflow_run, Desktop only| W
  W --> R["qa/runner"]
  R -->|suites| S["SubKit under test<br/>main build or signed release"]
  R -->|receipts| F["SoFaKit verification"]
  R -->|found-by-qa issue + evidence| I["GitHub issue"]
  I -->|critical, major| B["SoFaKit backlog fixer"]
  B -->|merge closes issue| W
```

A release run tests Desktop only when the release already carries the signed Desktop build. Otherwise a completed desktop-release for that tag starts the Desktop journeys, once the release carries `latest-mac.yml` and the dmg; a desktop-release that published nothing starts none.

## How SoFaKit checks a change

Run the cheap tiers first and stop at the first failure. Every command runs from the repository root.

| Tier | Command | What it proves | Typical runtime |
|---|---|---|---|
| Specs | `bun qa/runner/cli.ts features` | Every `features/*/spec.md` passes the SoFaKit rules, the index matches the folders, every proof exists and every screen of `packages/ui/contract/TARGET.md` has a spec ([features/README.md](../features/README.md)) | under 1 s |
| Runner | `bun test qa/runner && bun qa/runner/cli.ts specs --check` | The journey catalog, the tiers and the generated journey specs | under 1 s |
| Unit | `bun scripts/test-files-isolated.ts <test files>` | The tests an acceptance criterion names after `Proof: test` | seconds per file |
| Stories | `bun run verify ui` (needs `bunx playwright install chromium`) | Storybook builds and every story test passes: states, `play` interactions, axe | about 25 s on an Apple silicon Mac (98 files, 492 story tests) |
| Journeys, smoke | `bun qa/runner/cli.ts run --target main --tier smoke` | The chat-first offline feedback journey in one suite | budget 30 min, usually under 15 min, Docker |
| Journeys, regression | `bun qa/runner/cli.ts run --target main --tier regression` | Smoke plus 13 journeys in 7 more suites; runs sharded in the scheduled journeys workflow | budget 170 min, Docker |
| Journeys, full | `bun qa/runner/cli.ts run --target main --tier full` | Every automated journey; a journey without a tier counts as full | nightly |

The budgets are the sum of each suite's `budgetMinutes`, the most a suite may take; `bun qa/runner/cli.ts plan --tier <tier>` lists the suites. SoFaKit jobs run their checks in their own container with a job-local PostgreSQL (`.factory/setup.json`). The regression and full tiers run in the scheduled `journeys.yml` run. Known-failing journeys stay in the full tier, so the smoke and regression tiers stay green while a known defect is open.

## Reproduce a journey

```bash
bun qa/runner/cli.ts run --target main --only <journey-id>
bun qa/runner/cli.ts run --target v14.5.0 --suites <suite>
```

Linux suites need Linux with Docker, Desktop suites need macOS on Apple silicon. Without `SOFAKIT_URL` and `QA_PUBLISH=1` a run only prints its report.

## Chat-first journeys with Playwright Test

The chat-first journeys (`chat-first-*` in the catalog) are `@playwright/test` specs in [`chat-first/`](chat-first/). The suite has `kind: "playwright"`: the runner passes `--only` as `QA_ONLY`, and the [receipt reporter](chat-first/receipt-reporter.ts) writes `spec-results.json` in the runner's receipt format.

Run them locally with one command. It builds the engine image from your checkout, starts it with Docker Compose and the mock LLM, runs the specs and tears everything down:

```bash
bun qa/runner/cli.ts run --target main --suites chat-first
```

Add `--only <journey-id>` to run a single journey.

The report lists every journey. The evidence is in `.journeys/run/chat-first/evidence/`:

| Path | Content |
|---|---|
| `spec-results.json` | Receipt: one verdict per journey, with steps, expected and actual |
| `<journey-id>/NN-<step>.png` | Screenshot after each step |
| `<journey-id>/NN-<step>-axe.json` | axe result after each step (WCAG 2.1 A and AA) |
| `playwright/<test>/trace.zip` | Trace of a failed journey; open it with `node_modules/.bin/playwright show-trace <path>` |
| `engine.jsonl`, `teardown.json` | Engine events and the cleanup check |

For a fast loop against an engine that is already running, for example `bun run demo start --mock`, point the suite at it. It creates its own keys and a connector, then signs in through the browser:

```bash
QA_BASE=http://127.0.0.1:<port> QA_ADMIN_KEY=<admin key> bash qa/chat-first/run.sh
```

Rules for these specs:

- Each journey is a `journeyTest(id, title, body)` in a `*.journey.ts` file. Use `journey.step(action, expected, run)` for every user action. A step takes a screenshot, runs axe and records the step in the receipt.
- Read every effect back through the HTTP API with `journey.admin` (system key) or `journey.person` (a second personal key), never through the page.
- A serious or critical axe finding fails the step. Findings that the current Cockpit already has are listed with an id in [`axe-known.json`](chat-first/axe-known.json); remove an entry once its finding is fixed.
- Name Cockpit labels in English with their i18n key, for example “Review” (`reviewWorkflow.open`). When a spec has to match German copy on the page, import it from the Cockpit i18n catalog instead of typing it.
- Key steps compare against screenshot baselines in `chat-first/__screenshots__/<platform>/`. The viewport is 1440 × 960, the locale `de-DE` and the time zone `Europe/Berlin`, and animations are disabled. Run with `QA_UPDATE_BASELINES=1` to write new baselines. Fonts render differently per platform, so a platform without committed baselines records “no baseline yet” in the step instead of comparing; today only `darwin` baselines exist.
- A journey that a known customer defect blocks gets `{ defect: "F0xx" }`. The spec then runs as an expected failure, and the catalog entry is `known-failing` with the defect in `reason` and its tracking issue in `issue`. Mark the step that shows the defect with `{ shows: "F0xx" }`: if the journey fails earlier, the receipt reports it as blocked instead of as the known defect. Do not weaken the assertions.

## Add or change a journey

1. Edit `journeys/catalog.json`.
2. Run `bun qa/runner/cli.ts specs` to regenerate `journeys/**/*.md`.
3. Keep `bun test qa/runner` and `bun qa/runner/cli.ts specs --check` green.

A journey that exposes a product defect stays as `known-failing` with the defect in `reason` and the number of the GitHub issue that tracks it in `issue`. The catalog check refuses the entry without that number.
