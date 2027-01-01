# QA-14516 web-watcher journeys

Launcher suite `launcher-qa14516-web-watcher` (`qa/journeys/catalog.json`):

- `chat-web-watcher-tesla-financing-scheduled-in-three-turns`
- `chat-web-watcher-hymer-listings-scheduled-in-three-turns`

```sh
bun qa/runner/cli.ts run --target main --only chat-web-watcher-tesla-financing-scheduled-in-three-turns
bun qa/runner/cli.ts run --target main --only chat-web-watcher-hymer-listings-scheduled-in-three-turns
```

`local.sh` is the QA-14516 cockpit launcher shell: one server-mode Engine from the release pin through
`qa/lib/launcher.sh`, the QA-14473 readiness probes (a missing database, object store or Chromium writes a
blocked verdict per selected journey and exits 77) and the QA-14475 Engine-log check.

Nothing leaves the host. Each journey gives the workspace:

- an AI connection to `provider.mjs`, a synthetic offline provider on loopback that offers web search: OpenAI
  for Tesla (Responses or Chat Completions for the chat, Responses with the `web_search` tool for the step),
  Anthropic for Hymer (Messages, with the `web_search_20250305` server tool for the step). The connection is
  the workspace's chat model. A web search answers the journey's synthetic listings as JSON with URL
  citations, the shapes the Engine parses.
- a Gmail connector (template `google-gmail`) at the real address `https://gmail.googleapis.com/gmail/v1`, because
  SubKit approves a declared report delivery for that address only. Inside the disposable environment the address
  leads to `mailbox.mjs`, a synthetic mailbox that accepts `POST /gmail/v1/users/me/messages/send` with its bearer
  token, answers like Gmail and keeps every message: `local.sh` creates a run-local CA that only this Engine trusts
  (`QA_ENGINE_EXTRA_CA_CERTS`) and starts the Engine through `gmail-host.py` (`QA_ENGINE_WRAPPER`) in its own
  user, mount and network namespace. There the name leads to the mailbox, the database, the object store and the
  provider stay reachable, and no route leads to the internet. The host is unchanged and the Engine has no test
  exception. A host without unprivileged namespaces reports `blocked`.

The chat turns come from `author.mjs`, a scripted author that follows the guidance SubKit sends it
(`workflow-step-kinds.md`, "Web watcher → email": start from the solution `web-watcher-to-email`, put the goal's
query, threshold and recipient into its settings step, name the same recipient in the send step's `report_delivery`,
set the goal's schedule). It uses only tools the Engine
offers and takes the AI connection and the Gmail connector from the Engine's own tool results. Without the
guidance, a capable connection or a Gmail connector it ends the turn and says why, so the journey reports what
SubKit offered. When the goal names no recipient it builds the
draft and asks once before the preview.

`journey.mjs` bootstraps one synthetic workspace, reads the solution from `GET /v1/recipe-packs/solutions`, and
for each journey invites a member with two API keys (one acts, the other reads back). The member types the
journey's prompt in a new Cockpit chat, answers a follow-up question with the recipient (at most three user
turns) and confirms the final-run card. Read-back: the saved workflow, its trigger, definition and executions
over the second key; the mail in the synthetic mailbox. Journey 3 then starts a second run with the same
listings, which must send no mail.

`cases.mjs` holds the criteria and the pure verdicts (`judgeTesla`, `judgeHymer`).
