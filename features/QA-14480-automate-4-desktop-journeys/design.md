# QA-14480 design: automate 4 desktop journeys

Binding decision (issue #1606, option 1, recorded in
`features/QA-14476-automate-3-desktop-journeys/design.md:3`): journeys the SubKit Desktop runner can
serve run **black-box** in the launcher desktop-chat suite (`launcher-qa14476-desktop-chat`); a journey
that needs the signed macOS app joins `desktop-nightly` and reports `blocked` (exit 77) off macOS. Only
`given`/`channel`/`readback`/`status`/`suite`/`source` of the catalog entries change; the criteria stay.
Nothing under `apps/`, `packages/` or `scripts/` changes.

## Which journey runs where

| Journey | Needs | Suite |
|---|---|---|
| `desktop-chat-opens-public-website-with-no-allowed-sites` | the runner's browser policy, the Engine's device boundary and asks, the device listing | `launcher-qa14476-desktop-chat` (black-box) |
| `desktop-private-address-refused-without-ask` | same | `launcher-qa14476-desktop-chat` (black-box) |
| `desktop-allow-app-from-ask-then-step-runs` | the ask dialog, the app's signed identity (`appForBundleId`) and the allowance write; all live in the Electron main process (`apps/desktop/src/main/device-glue.ts` `askToAllowApp`) | `desktop-nightly` |
| `desktop-decline-app-ask-nothing-done` | same: “the app is not added” is decided by the main process | `desktop-nightly` |

A black-box host that plays the main process would itself write (or not write) the allowance, so
journeys 3 and 4 would only judge the harness. They need the signed app.

## Part plan

| Part | Journeys (AC) | Files | Tested by |
|---|---|---|---|
| 1 | journeys 1 and 2 (AC-1, AC-2, AC-5) | `qa/desktop-chat-blackbox/{browser-cases.mjs,journey.mjs,cases.mjs,fake-agent-browser.mjs,local.sh}`, catalog, generated specs | `qa/runner/qa14480.test.ts` (pure verdicts, catalog registration); live `bun qa/runner/cli.ts run --target main --only <id>` on the job's PostgreSQL |
| 2 | journeys 3 and 4 (AC-3, AC-4, AC-5) | `qa/desktop/nightly/` (journey DSL entries, chat trigger with a scripted model, native ask via Accessibility, readback of `local-allowances.json` and the device), catalog | Python unit tests of the verdicts; `local.py` exits 77 off Apple Silicon macOS |

## Part 1: journeys 1 and 2 in the black-box suite

| File | Role |
|---|---|
| `browser-cases.mjs` | Pure core: `browserScript` (scripted model: `browser_open` with the address the person named, then text), `browserTurn`, `refusalOf`, `asksOf`, `publicChecks`, `privateChecks` |
| `journey.mjs` | `openAddress(id, prompt, checks)`: runner with personal use on, `sites: []` and the fake browser (Example Domain page), chat as the Cockpit, readbacks; `retire` moves a finished device's heartbeat back a day so later journeys' chats cannot pick it. The browser journeys run first. |
| `fake-agent-browser.mjs` | Logs the origin of every `agent_browser_open` (never a path or value) |
| `cases.mjs` | `judge`/`blocked` know the expected text of the browser journeys |
| `local.sh` | Default `QA_ONLY` and the harness digest include the new journeys |

Readback, independent of the chat answer:

- Journey 1: `device_commands` `browser.open` done without a refusal; the fake browser opened
  `https://example.com`; the tool result the model got back opened at that origin and is no refusal;
  no chat card (`GET /v1/conversations/{id}/cards`), no `conversation_elicitations` row and no ask
  message from the runner to the Desktop app; `GET /v1/devices` `allowance_counts` before and after
  are equal with `site` 0, and the device's website allowances stay empty. Given: the device reports
  `browser` under `capabilities.personal` with `site` 0.
- Journey 2: the tool result or the device command carries `private_address` in a refusal; the fake
  browser never opened `http://192.168.1.10`; no card, no confirmation, no device ask.

The expected behaviour comes from the criteria and the guide (`subkit-desktop.en.md:188`, “Reading and
preparing run without a question. Opening a page …”).
