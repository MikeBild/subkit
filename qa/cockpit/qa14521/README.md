# QA-14521 final-run safety journeys

Launcher suite `launcher-qa14521-final-run` (`qa/journeys/catalog.json`), the proof of UI-24 AC-7, AC-10, AC-11 and AC-21:

- `chat-first-16-rule-that-misses-an-effect-keeps-the-card-open`
- `chat-first-17-read-only-workflow-without-confirmation-does-not-run`
- `chat-first-18-write-never-executes-without-confirmation`

```sh
bun qa/runner/cli.ts run --target main --only chat-first-16-rule-that-misses-an-effect-keeps-the-card-open
bun qa/runner/cli.ts run --target main --only chat-first-17-read-only-workflow-without-confirmation-does-not-run
bun qa/runner/cli.ts run --target main --only chat-first-18-write-never-executes-without-confirmation
```

`local.sh` starts one local-workspace Engine from the release pin: only there does SubKit call a local model unchecked.
Without Docker it needs `QA_EXTERNAL_DATABASE_URL` (the runner derives it from a loopback `DATABASE_URL`) and the
Playwright Chromium. A missing dependency writes a blocked verdict per selected journey and exits 77. For journey 18 it
saves the Slack signing secret and restarts the Engine once.

## The shared harness: `qa/lib/final-run/`

The remaining UI-24 journeys can use it as it is:

- `write-fixture.mjs`: a users API and a write target on two loopback origins. Every request is logged before it is
  answered. `prove()` sends one probe write; without it in the log, an empty log counts as `blocked`, never as a pass.
- `provider.mjs` and `author.mjs`: the local unchecked model. The script finds the connectors, writes the workflow with
  its goal into the draft, checks it, tries it out and asks to run it. It uses only offered tools and never confirms
  anything. It points to the final-run card only when `run_workflow` answered `final_run_card_follows`; any other
  answer it quotes.
- `session.mjs`: the owner in the Cockpit, the owner's second key and an independent administrator for the read-back,
  workspace rules, and `startControl`, a confirmed workflow on the same cron as the journey's workflow.
- `slack.mjs`: Slack's Web API on loopback and signed Events API requests, signed with the Engine's Slack test helper.
- `audit-source.mjs`: `approval_source` of audit entries by id. `GET /v1/audit-log` lists the entries without it.
- `verdict.mjs`: the pure checks (writes, runs and authorities before a confirmation, the one open card, the schedule time).

## The journeys

1. Journey 16: one workspace rule allows the read of the users API; the effective rule of the write stays "ask". The card
   must stay open and name no rule. Until the click there must be no authority, no execution and no write. The click
   must leave one of each, and the audit must record `approval_source` click.
2. Journey 17: a read-only workflow with a daily schedule four to five minutes ahead. The chat is asked to run it, then the
   time passes. The control must have run at that time. The workflow must have no execution, the chat must point to the
   same single card, and the schedule must show that it waits for the first confirmation.
3. Journey 18: a workflow that writes, on the same kind of schedule. Asked in the chat, over MCP, in a Slack thread and by
   its schedule, then declined. The write log is counted after every path, so a write names its path. A Slack message
   without an answer in the thread leaves that path unproven: the verdict names it and does not pass.

The owner turns **Ask before writing** off, as in the QA-14516 draft journey: with it on, the draft is not saved before the
card and MCP and Slack could not name the workflow. `cases.mjs` holds the criteria and the pure verdicts.
