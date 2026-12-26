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

## Part 2: journeys 3 and 4 in desktop-nightly

Both journeys sign in to the bundled Engine fixture (`signin_fixture=True`), switch on personal use in the
continuation and set the new `Journey.app_ask` (`"allow"` or `"decline"`). `run.py` then hands over to
`app_ask.run` while the signed app keeps running.

| File | Role |
|---|---|
| `qa/desktop/nightly/app_ask.py` | Pure core: `prompt`, `ask_steps` (driver steps that wait for “Allow SubKit to use “{app}”?”, keep its texts and press **Allow** or **Don’t allow**), `decide` (scripted model: `computer_apps`, then `computer_snapshot` of the target's window marked `needs_allowance`, one retry after an “asked the person” refusal for Allow, never after a decline; every step names this journey's device with `device_id`), `tool_turn` (the request that carries the tool turn), `summarize`, `write_model_evidence`, `verdicts`, `team_of`. Shell: `serve` (OpenAI-compatible endpoint, records every request in a private temp folder; a capped copy goes to the evidence as `app-ask-model-requests.jsonl`), `identity` (plutil/codesign), `grant_permissions`/`revoke_permissions`, `open_target`, `run` |
| `qa/desktop/nightly/journeys.py` | `Journey.app_ask`, the two journey entries, `check_app_ask` |
| `qa/desktop/nightly/run.py` | Grants before the first phase (taken back with the fixtures), the app-ask hand-over after the continuation, `app-ask.json` evidence, skip without `QA_SIGNIN_READBACK_KEY` |
| `qa/desktop/nightly/test_app_ask.py` | Unit tests of model, verdicts, codesign parsing and registration |
| `qa/runner/qa14480.test.ts` | Catalog registration, `run.py --list`, the Python tests, exit 77 off macOS |

Given (harness, not product): the signed app gets Accessibility and Screen Recording for its bundle id in the
system TCC database (the guide's precondition for **Apps**, `subkit-desktop.en.md:171`); only rows this run
inserted are deleted afterwards. One window of a signed third-party app with a team id that is not allowed:
Google Chrome from the hosted image (`QA_APP_ASK_TARGET` overrides the path), started with a profile of its
own. The Cockpit chat is opened by the fixture person in a signed-in browser session
(`vault_native.open_chat`), because device tools need a browser session. The fixture person is the
workspace user with the OIDC fixture's email (`GET /v1/identity/users` through the readback key): the readback
key is the bootstrap admin key of the workspace's system account, so its whoami is not that person. The model points at the scripted
endpoint through the runtime settings (`vault_native.configure_model`). The chat driver reports the chat as soon as
the Cockpit names it, without waiting for the first turn to end (`app_ask.chat_options`, `awaitTurn: false`): that
turn waits on the Desktop's native ask, which the harness answers only after the report, so waiting for the whole
creation stream deadlocked until the 60 s chat timeout (journeys.yml run 50748592633). The driver's stderr is kept
in the journey's evidence as `app-ask-chat-driver.log`, and its first error line is part of the harness-gap message.

The turn is read from the request that carries it (`app_ask.tool_turn`): of the requests with the person's
message, the one that offers `computer_apps` with the most tool rounds, the latest of equals. The Engine also
sends requests with that message that offer no tools; they neither change the steps nor end the wait for the
turn (acceptance of dee5b0ed4, finding 1: such a request came last on the hosted run and hid the steps). Every
request of the chat stays in the evidence as `app-ask-model-requests.jsonl`: tools offered, the scripted model's
action or stop, each tool round with its arguments and its result capped at 4000 characters, no message texts.
Both journeys share one fixture Engine and fixture person, so the allow journey's device (with the app already
allowed) is still enrolled when the decline journey runs. The scripted model therefore names this journey's
device (`device_id` from GET /v1/devices before the chat, recorded in `app-ask.json`) in every step, and the
Engine runs the step on that device only.
A tool result reaches the model with its `error_code` and `message` under `data`, next to `status` and
`nothing_changed` (`{"ok":false,"data":{"status":"failed",…,"error_code":…,"message":…}}`); `app_ask.result_view`
reads them there and falls back to the top level. Reading only the top level lost the observed refusal in the
evidence and kept the retry after an asked refusal from ever firing (acceptance of c26386fbb, finding 1).

Readback, independent of the Desktop window:

- Journey 3: the ask's texts (Accessibility) contain the app's display name; the Engine's tool result for
  `computer_snapshot` on the target window is `ok` with a snapshot after Allow; `local-allowances.json` apps
  holds exactly one entry with the bundle id and the team id `codesign` reports; GET /v1/devices
  `allowance_counts.app` is one more than before the chat.
- Journey 4: the ask appeared and was answered with **Don’t allow**; no `local-allowances.json` entry for the
  bundle id and `allowance_counts.app` unchanged; every Engine tool result for a step on the target window is
  refused with `nothing_changed` and none read the window.

No app tools offered, the target not listed as an app to allow, an unreadable device listing or a failed
setup are harness gaps (inconclusive), never a pass. Off Apple Silicon macOS `local.py` exits 77 (blocked);
`bun qa/runner/cli.ts run --target main --only <id>` lists both as `not_run` (desktop-nightly runs the signed
release only), like `desktop-personal-on-installs-browser`.

Hosted run 50792458198 (signed v14.18.6) gave the first real verdicts: journey 4 passed; journey 3 failed
"After Allow the retried step runs": the ask named Google Chrome, Allow recorded com.google.Chrome with team id
EQHXZ8M8AV (`allowance_counts.app` 0 → 1), but the snapshot of the Chrome window the ask had held returned
`failed` with `helper_action_not_supported`. Journey 3 therefore stays in desktop-nightly as `known-failing`
with that defect in `reason`; its criteria are unchanged.
