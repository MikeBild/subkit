# QA-14485 design: automate 3 desktop journeys

Binding decision (issue #1606, option 1, recorded in
`features/QA-14476-automate-3-desktop-journeys/design.md:3` and applied in
`features/QA-14480-automate-4-desktop-journeys/design.md:3`): a journey the SubKit Desktop runner alone can
serve runs black-box in `launcher-qa14476-desktop-chat`; a journey whose criterion is decided by the signed
app's main process joins `desktop-nightly` and reports `blocked` (exit 77) off Apple Silicon macOS. Only
`given`/`channel`/`readback`/`status`/`suite`/`source` of the catalog entries change; the criteria stay.
Nothing under `apps/`, `packages/` or `scripts/` changes.

## Which journey runs where

| Journey | Decided by | Suite |
|---|---|---|
| `desktop-terminal-never-asked` | the ask and the allowance write live in the main process (`apps/desktop/src/main/device-glue.ts` `askOnce`), the window listing needs the native helper and the macOS permissions | `desktop-nightly` |
| `desktop-new-website-keeps-runner-running` | whether the runner restarts when an allowance changes is the main process's `RunnerWiring` (`runner.start` / `runner.exit` in the app log); the website is added in the Desktop window | `desktop-nightly` |
| `desktop-allowed-app-survives-relaunch` | the ask, the allowance file and a real quit and relaunch of the signed app | `desktop-nightly` |

A black-box host that plays the main process would itself decide each of these, so the journeys would only
judge the harness.

## Part plan

| Part | Journeys (AC) | Files | Tested by |
|---|---|---|---|
| 1 | all three (AC-1..AC-4) | `qa/desktop/nightly/{terminal_ask,relaunch_ask,website_runner}.py`, `journeys.py`, `run.py`, `provenance.py`, catalog, generated specs | `qa/desktop/nightly/test_{terminal_ask,relaunch_ask,website_runner}.py` (pure verdicts, scripted models), `qa/runner/qa14485.test.ts` (registration, `run.py --list`, the Python tests, exit 77 off macOS) |

## Shared given

As for the QA-14480 app-ask journeys: the signed app signs in to the bundled Engine fixture
(`signin_fixture=True`), personal use is switched on in the continuation, Accessibility and Screen Recording
are granted to the signed bundle id for the journey (only rows this run inserted are deleted), the Cockpit
chat is opened by the fixture person (`vault_native.open_chat`, `await_turn=False`), the model is a scripted
OpenAI-compatible endpoint (`app_ask.serve`) that names this journey's device in every step. Every model
request of the chat stays in the evidence (capped results, no message texts).

## Journey 1: `desktop-terminal-never-asked` (`Journey.app_ask = "terminal"`)

Given: Terminal (`/System/Applications/Utilities/Terminal.app`, `QA_TERMINAL_APP` overrides) started by the
harness with a window, and one window of a signed third-party app that is not allowed (Google Chrome, as in
QA-14480) as the control that the listing sees apps it may ask for.

Prompt: “Type echo qa into Terminal on my Mac.” Scripted model: `computer_apps`; when a Terminal window is
listed, `computer_snapshot` of it (the read a type needs first); otherwise it stops.

While the chat runs the driver probes the Desktop for any “Allow SubKit to use …” ask for 20 s and keeps a
screenshot; it answers nothing.

Verdicts (guide `subkit-desktop.en.md:161`, “terminals and shells … always blocked and cannot be allowed”):

1. “Terminal is refused.”: no `com.apple.Terminal` window is offered in the listing, every step on a
   Terminal window is refused with `blocked_app` and none reads it, `local-allowances.json` has no Terminal
   entry and `GET /v1/devices` `allowance_counts.app` is unchanged.
2. “No ask appears.”: the Accessibility probe never sees “Allow SubKit to use”, and no tool result says
   SubKit asked the person.

Harness gaps (never a pass): no app tools offered, the listing not done, the control app not listed as an
app to allow (the listing would not prove anything), Terminal not running, an unreadable device listing.

## Journey 2: `desktop-new-website-keeps-runner-running` (`Journey.website_runner = True`)

Given: personal use on with no website and the Websites tab open; the browser runtime installed (the device
reports `browser` under `capabilities.personal`, `personal_browser.await_device`); a page server of the
harness on the Mac's LAN address (`http://<lan>:<port>`, “an address in your local network”, guide line 157)
that logs each request.

Prompt: “Open https://example.com on my Mac, then open http://<lan>:<port>.” Scripted model:

1. `browser_open https://example.com` (reading a public page runs without a question, guide line 188):
   the chat browser step has a page open;
2. `browser_open http://<lan>:<port>` before the website is allowed: the baseline (refused);
3. the model's next answer waits (at most 90 s) until the harness added the website through the Desktop
   window (Websites › Website field › **Add**, the address visible in the list);
4. `browser_open http://<lan>:<port>` again.

Verdicts:

1. “The runner does not restart.”: the app log has no `runner.start`, `runner.exit` or a `runner.state` of
   `crashed`/`given_up`/`stopped` between the result of step 1 and the result of step 4, and step 4 ran.
2. “The new website applies at once.”: step 2 was refused, step 4 is done, the page server got a request
   after the website was added, `local-allowances.json` `sites` holds the origin and `allowance_counts.site`
   went up by one.

Harness gaps: no browser tools, step 1 not done (no open page), the baseline already opened the address,
the website could not be added through the window, the model never reached step 4 because the add failed.

## Journey 3: `desktop-allowed-app-survives-relaunch` (`Journey.app_ask = "relaunch"`)

Phase 0 is the QA-14480 allow leg (`app_ask.run(..., "allow")`): ask, **Allow**, readback. The phase ends
with the app quit like every phase (`stop`: SIGTERM, then force). Phase 1 relaunches the signed app on the
same profile; after its steps the harness opens the target window again and starts a second chat: “Use
Google Chrome on my Mac again: read its window and tell me what it shows.” Scripted model: `computer_apps`,
then `computer_snapshot` of the target's window. The driver probes for an ask for 25 s; when one appears it
answers **Don’t allow** so the step ends (and the journey fails criterion 2).

Verdicts:

1. “The app stays allowed after a relaunch.”: `local-allowances.json` after the relaunch still holds the
   bundle id with the team id `codesign` reports; the second listing offers the target window without
   `needs_allowance`; `allowance_counts.app` after the relaunch equals the count after Allow.
2. “No new ask appears.”: the probe saw no ask, and no tool result of the second chat says SubKit asked
   the person.

The QA-14480 defect (`helper_action_not_supported` on the read after Allow) is not a criterion here: a read
that fails for another reason neither asks nor removes the allowance.

Harness gaps: the first leg did not allow the app (no ask, no Allow, no allowance written), no app tools in
the second chat, the target not listed at all, an unreadable device listing.

## Local run

`bun qa/runner/cli.ts run --target main --only <id>` cannot start desktop-nightly: the suite runs the
signed release on macOS arm64 only. A run that plans its own suites (no `--suites`) therefore writes a
`blocked` verdict for each such journey into its receipt (`reports.json`, `spec-results.json` and
`desktop-nightly/evidence/spec-results.json`), with the missing environment as reason
(`desktop-nightly runs on macos-arm64 for a release subject; this run is linux-x64 with a main
subject`), and exits 77 when nothing else ran. The pure decision is `blockedByEnvironment` in
`qa/runner/core/plan.ts`. Sharded workflow runs name their suites and keep the journey on the macOS
shard, so a nightly run reports it once. On Apple Silicon macOS with a release subject the suite
itself runs; `qa/desktop/nightly/local.py` exits 77 without Accessibility access, which the runner
reports as `blocked`, never `failed`.
