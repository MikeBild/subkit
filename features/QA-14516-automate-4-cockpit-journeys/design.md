# QA-14516 design

All changes stay under `qa/`, plus this design note and the lower German-text budgets that the
translation frees (`.factory/rules.md`). No product code changes.

## Part plan

| Part | Journeys (criteria) | Files | Proof |
|---|---|---|---|
| 1 | `chat-first-draft-saved-automatically-before-final-run` (AC-1, AC-5), `chat-mcp-declines-task-save-and-retries-with-new-approval` (AC-4, AC-5) | `qa/cockpit/qa14516/{local.sh,journey.mjs,cases.mjs,README.md}`, `qa/runner/qa14516.test.mjs`, catalog, regenerated specs | verdict tests; `bun qa/runner/cli.ts run --target main --only <id>` on the job's PostgreSQL and S3 |
| 2 | `chat-web-watcher-tesla-financing-scheduled-in-three-turns` (AC-2, AC-5), `chat-web-watcher-hymer-listings-scheduled-in-three-turns` (AC-3, AC-5) | `qa/cockpit/qa14516-web-watcher/` (synthetic OpenAI and Anthropic providers with web search, contract-faithful synthetic Gmail mailbox, suite shell, verdicts), its test, catalog, specs | verdict tests; the same local run |

Part 2 needs a different Engine configuration (a synthetic AI provider instead of the built-in mock, a
Gmail connector on a synthetic mailbox), so it gets its own launcher suite, `launcher-qa14516-web-watcher`.
The shared shell is reused: the QA-14511 launcher prologue and the QA-14475 Engine-log check.

## Part 1: components and edges

One launcher suite, `launcher-qa14516-cockpit`, in `qa/cockpit/qa14516/` runs both journeys on one
server-mode Engine with the built-in mock LLM. It follows the accepted QA-14511 cockpit suite:

- `local.sh` (shell): `qa/lib/launcher.sh` starts the signed Engine from `qa/coverage/release-pin.json`
  on the Compose PostgreSQL/MinIO or, without Docker, on `QA_EXTERNAL_DATABASE_URL` and
  `QA_EXTERNAL_OBJECT_STORAGE_*`, isolates its runtime and tears it down. The QA-14473 readiness probes and
  a Chromium check write one blocked verdict per selected journey and exit 77.
- `journey.mjs` (imperative shell): bootstraps one synthetic workspace, points the public base URL at the
  Engine (approval links), invites one member per journey (an acting key and a separate read-back key),
  runs the selected journeys and writes `attempt.json`. Every HTTP and MCP call it makes is claimed there,
  and so is every execution it read back; Cockpit steps run in Chromium contexts signed in with an API key.
  The MCP client is the shared `qa/exploratory/mcp-member-task/client.mjs`.
- `cases.mjs` (functional core): the criteria and one pure verdict per journey
  (`judgeDraftBeforeFinalRun`, `judgeDeclineThenAllow`) plus `isFinalRunCard`.
- Engine-log check: `qa/cockpit/qa14475/verify.py`, unchanged.

The catalog `source` of both journeys points at `qa/cockpit/qa14516/journey.mjs`. Journey 4's German goal
and action are translated with the approved spec's wording; its readback, a stale observation dump, now
names the read-back channels. Journey 1 drops its `reason` (the final-run card prerequisite #1170 is merged).

## Journeys, expectations and the independent read-back

Expected behaviour comes from the catalog criteria and the documentation:
`first-workflow.en.md` ("Try it out": the trial run holds back every write and SubKit asks nothing up to
there; "Confirm it once": one final card), `when-subkit-asks.en.md` and `mcp-clients.en.md` (an MCP write
that needs a person answers `needs_confirm` with an approval link; **Allow once** permits exactly that call,
run with `confirm_tool_call`; declined, nothing runs).

1. `chat-first-draft-saved-automatically-before-final-run`: the given says **Ask before writing** is off. A
   new member follows the workspace recommendation (on), so the member turns it off with
   `PUT /v1/identity/me/setup` (the Cockpit's Rules page call) and the read-back key confirms it. The member
   asks a new Cockpit chat for a workflow and clicks nothing. The read-back key polls the workflow list, the
   new workflow, its executions, `GET /v1/conversations/{id}/cards` and the conversation's pending decision
   until the final-run card (the open `ask_user_confirm` card of the pending `save_workflow_draft` decision)
   opens. Verdict: one new workflow with a draft version, no live version, never `active`; no execution of
   it, and every execution of the workspace (owner key) holds its writes back (the documented trial run);
   the final-run card is the only card the conversation ever showed and the only open one, over HTTP and in
   the Cockpit (one approval card, one **Save and run now**); a fresh Cockpit session lists the workflow.
2. `chat-mcp-declines-task-save-and-retries-with-new-approval`: an MCP client with `mcp:authoring` calls
   `save_task`; the member opens the approval link in the Cockpit and selects **Decline**; the client's
   `confirm_tool_call` must be refused and no task exists (member read-back key and the owner's
   `GET /v1/tasks?owner_id=`). A fresh `save_task` gets a new approval; after **Allow once** the
   `confirm_tool_call` stores exactly one task that both read-backs list, with no run
   (`GET /v1/tasks/{id}/runs`). The given "Signed v12.1.6 Engine in Managed Cloud" runs locally against
   `--target main`, as the check decided.

A step that throws fails its journey with the step name; a setup failure blocks every selected journey. A
journey that exposes a product defect on `main` is registered `known-failing` with the defect in
`reason`; both part-1 journeys pass on `main` and are `automated`.

## Tests

`qa/runner/qa14516.test.mjs`: catalog registration and `--only` selection per journey, English catalog text
that keeps the spec's criteria, one fault per checked behaviour for both verdicts, and the blocked
environment (no database: exit 77 and one blocked verdict per selected journey). Live proof:
`bun qa/runner/cli.ts run --target main --only <id>` on the job's PostgreSQL and S3.
