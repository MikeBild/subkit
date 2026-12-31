# QA-14516 design

All changes stay under `qa/`, plus this design note and the lower German-text budgets that the
translation frees (`.factory/rules.md`). No product code changes.

## Part plan

| Part | Journeys (criteria) | Files | Proof |
|---|---|---|---|
| 1 | `chat-first-draft-saved-automatically-before-final-run` (AC-1, AC-5), `chat-mcp-declines-task-save-and-retries-with-new-approval` (AC-4, AC-5) | `qa/cockpit/qa14516/{local.sh,journey.mjs,cases.mjs,README.md}`, `qa/runner/qa14516.test.mjs`, catalog, regenerated specs | verdict tests; `bun qa/runner/cli.ts run --target main --only <id>` on the job's PostgreSQL and S3 |
| 2 | `chat-web-watcher-tesla-financing-scheduled-in-three-turns` (AC-2, AC-5), `chat-web-watcher-hymer-listings-scheduled-in-three-turns` (AC-3, AC-5) | `qa/cockpit/qa14516-web-watcher/{local.sh,journey.mjs,cases.mjs,author.mjs,provider.mjs,mailbox.mjs,README.md}`, `qa/runner/qa14516-web-watcher.test.mjs`, catalog, specs | author, provider, mailbox and verdict tests; the same local run |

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

## Part 2: components and edges

One launcher suite, `launcher-qa14516-web-watcher`, in `qa/cockpit/qa14516-web-watcher/`, on the same shell as
part 1 (`local.sh` differs only in its directory and the hashed harness files).

- `provider.mjs` (shell): a synthetic offline AI provider on loopback. OpenAI wire for journey 2: the chat
  of an OpenAI AI connection on a custom base URL arrives as Responses (`/v1/responses`, streamed) or Chat
  Completions; the `web_search` step arrives as Responses with the `web_search` tool. Anthropic wire for
  journey 3: Messages (`/v1/messages`) for the chat, and the step with the `web_search_20250305` server tool.
  A web search answers the journey's synthetic listings as JSON with URL citations; the unit test settles the
  answer through the Engine's own `parseWebSearchResponse`/`settleWebSearch`.
- `author.mjs` (functional core): the scripted chat author. It follows the guidance the Engine sends
  (`workflow-step-kinds.md`, "Web watcher → email"): it takes the AI connection from `ai_connection_status`,
  the Gmail connector from `find_connector`, writes the solution `web-watcher-to-email` (read by the harness
  from `GET /v1/recipe-packs/solutions`) with the goal's schedule, query, threshold and recipient through
  `edit_workflow_patch`, runs the checks the Engine names (`inspect_workflow_draft`, `validate_draft`,
  `dry_run_workflow`) and asks `ask_user_confirm` (`save_workflow_draft`), which opens the final-run card. It
  follows the Engine's refusals: a reserved address (`watcher@example.com`, `workflow_placeholder_destination`)
  makes it ask with `ask_user_text`; "build and preview first" (destination-first) makes the recipient a
  workflow input, previews, and asks with `ask_user_form`. It uses only tools in the Engine's palette and
  never invents what SubKit did not offer; any other refusal ends the turn with SubKit's message.
- `mailbox.mjs` (shell): a synthetic Gmail mailbox (`POST /gmail/v1/users/me/messages/send`, bearer token,
  Gmail's answer shape) that decodes and keeps every message: the independent read-back of the mail.
- `journey.mjs` (imperative shell): per journey an AI connection (owner, `POST /v1/settings/ai/connections`,
  routed as the chat model with `PUT /v1/settings/ai/roles/chat`), a Gmail connector with its credential
  (owner: storing a credential needs `vault:write`, which a member lacks), and a member with an acting and a
  read-back key. The member types the journey's prompt in a new Cockpit chat, answers question cards with the
  mailbox's deliverable address (at most three user turns) and confirms the final-run card. Read-back over
  the second key: workflow, lifecycle, trigger, definition, executions; the mail from the mailbox. Journey 3
  starts a second run with the same listings (`POST /v1/executions` under the workflow's execution authority).
  The AI connection is removed after each journey, so the next one starts without it.
- `cases.mjs` (functional core): criteria, prompts, listings and the verdicts `judgeTesla`, `judgeHymer`.

### Finding on `main`

Both journeys stop at the draft: `edit_workflow_patch` refuses the published solution with
`workflow_cycle_detected` "search → search (via jsonata_bare)". The cycle check
(`apps/engine/src/workflows/core/dag.ts`, `BARE_PATH_RE`) reads the words "matches the search." in the
`web_search` step's own `instructions` as a reference of the step `search` to itself, and the patch gate
(`edit-workflow-patch.ts`, `stepCycles`) counts self-loops, while the save validator (`cycleIssues`) drops
them. No workflow is saved or scheduled within three turns, so both journeys are `known-failing` with this
defect in `reason` (AC-2, AC-3: `failed` with the observed behaviour).
