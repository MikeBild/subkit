# QA-14516 cockpit journeys

Launcher suite `launcher-qa14516-cockpit` (`qa/journeys/catalog.json`):

- `chat-first-draft-saved-automatically-before-final-run`
- `chat-mcp-declines-task-save-and-retries-with-new-approval`

```sh
bun qa/runner/cli.ts run --target main --only chat-first-draft-saved-automatically-before-final-run
bun qa/runner/cli.ts run --target main --only chat-mcp-declines-task-save-and-retries-with-new-approval
```

`local.sh` is the QA-14511 launcher shell. It starts one server-mode Engine with the built-in mock LLM
from the release pin through `qa/lib/launcher.sh`. Without Docker it needs `QA_EXTERNAL_DATABASE_URL`
(the runner derives it from a loopback `DATABASE_URL`), `QA_EXTERNAL_OBJECT_STORAGE_*` and the Playwright
Chromium. A missing or unreachable dependency writes a blocked verdict per selected journey and exits 77.

`journey.mjs` bootstraps one synthetic workspace and sets the public base URL to the Engine, so approval
links point at it. Every member it invites has two API keys: one acts, the other reads back. Cockpit steps
run in Chromium, signed in with an API key.

1. Draft before the final run: the member turns **Ask before writing** off (the journey's given; a new
   member follows the workspace's recommendation, which is on), opens a new Cockpit chat and asks for a
   workflow. Without a click the journey polls with the second key until the final-run card opens. The new
   workflow must be in Workflows with a draft version and no live version, never `active`; no execution of
   it may exist and every execution of the workspace (owner key) must be a trial run that holds its writes
   back. The final-run card must be the only card the conversation ever showed and the only open card, over
   HTTP (`GET /v1/conversations/{id}/cards`) and in the Cockpit, and a fresh Cockpit session must list the
   workflow under Workflows.
2. Decline, then Allow once: an assistant connected over MCP (`mcp:authoring`) calls `save_task`, gets
   `needs_confirm` and an approval link; the member opens the link in the Cockpit and selects **Decline**.
   `confirm_tool_call` must be refused and neither the member's second key nor the owner's task API may list
   a task. A fresh `save_task` gets a new approval; after **Allow once** `confirm_tool_call` must store
   exactly one task, both read-backs must list exactly it, and it must have no run.

`cases.mjs` holds the criteria and the pure verdicts against the catalog criteria and the documentation
(`first-workflow.en.md`, `when-subkit-asks.en.md`, `mcp-clients.en.md`). The approval links carry one-time
grants; they are redacted from the evidence. The Engine-log check is `qa/cockpit/qa14475/verify.py`:
every HTTP call the journey claims must be in the Engine log, and every execution in the log must be one
the journey read back (the trial run); Cockpit requests are counted.
