# QA-14521 design

All changes stay under `qa/`, plus this note. No product code changes. One run, no part plan.

## Components

**Shared harness `qa/lib/final-run/`** (for these and the remaining UI-24 journeys of #1655):

| File | Role |
|---|---|
| `write-fixture.mjs` | Users API and write target on two loopback origins; logs every request before it answers; `prove()` shows that the log records a write |
| `author.mjs` | Pure script of the chat model: next move from the Engine's own request; points to the card only when the Engine says one follows, never confirms |
| `provider.mjs` | OpenAI-compatible model server around `author.mjs`, the "local unchecked model"; reuses the wire formats of `qa14516-web-watcher` |
| `slack.mjs` | Slack Web API and signed Events API requests; signs with the Engine's Slack test helper |
| `session.mjs` | Owner in the Cockpit (Chromium), second owner key, independent administrator, setup steps, schedule control |
| `audit-source.mjs` | Reads `approval_source` of audit entries by id |
| `verdict.mjs` | Pure checks shared by the verdicts: writes and runs before a confirmation, card, schedule time |

**Suite `launcher-qa14521-final-run`** in `qa/cockpit/qa14521/`: `local.sh`, `journey.mjs` (shell), `cases.mjs`
(criteria and one pure verdict per journey). Reused: `qa/lib/launcher.sh`, the QA-14473 database probe, the
restart helper of `cockpit-source-view-b`, the QA-14475 Engine-log check, the MCP client of `mcp-member-task`.
`launcher.sh` gets one opt-in variable, `QA_ENGINE_SLACK_API_URL`, passed to the Engine as `SLACK_API_URL`.

## Inputs and triggers

- *Local unchecked model*: SubKit marks a model unchecked only in a local workspace
  (`apps/engine/src/conversations/model-trust.ts:50`), so the suite runs one `local_workspace` Engine. Slack events
  are not among the capabilities that are off there (`identity/local-workspace.ts:13`).
- *Slack*: the Chat SDK adapter reads `SLACK_API_URL`; the signing secret needs an Engine restart, so `local.sh`
  saves it in a preparation phase and restarts once, only when journey 18 is selected.
- *Schedule*: a daily cron a few minutes ahead. A control workflow, confirmed over the API, has the same cron: only
  when it ran did the time pass with a working scheduler. Otherwise the verdict is `blocked`.
- *Draft before the card*: the owner turns **Ask before writing** off, as in the accepted QA-14516 draft journey;
  otherwise the draft is not saved and MCP and Slack have no workflow to name.
- *`approval_source`*: `GET /v1/audit-log` returns the entry without this field. The independent key finds the entry;
  the stored value is read by its id from the Engine's database.

## Verdicts

`cases.mjs` judges observations only. A violated criterion is `failed` with the observed behaviour. Missing proof
(probe not logged, control did not run) is `blocked`. In journey 18 every path has its own line, so a path that was
not exercised is named and the journey does not pass.

## Tests

`qa/runner/qa14521.test.mjs`: registration and `--only` selection (AC-1..AC-3, AC-5), one fault per checked
behaviour, AC-4 with the real write fixture (a write before the confirmation fails, the same write after it passes),
the script and the Slack signature, and the blocked environment (exit 77). Live proof:
`bun qa/runner/cli.ts run --target main --only <id>`.

## Decisions

- Separate Engine per journey rejected: a restart and warm-up each. The journeys share one workspace and get their
  own connectors, workflow and conversation; the rule of journey 16 is removed before the next one starts.
- Built-in mock LLM rejected: its plans have no workflow that posts to a fixture and it cannot be scripted from
  outside the process.
- The journeys use neutral workflow titles: a title with "write" or "daily" makes SubKit read "Run the workflow …" as a
  new build. That is a separate product finding, reported with the build and not covered by these criteria.
