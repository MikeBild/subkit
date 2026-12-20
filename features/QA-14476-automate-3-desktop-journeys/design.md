# QA-14476 design: automate 3 desktop journeys

Binding answer (issue #1606, option 1): journeys 1 and 2 run **black-box** in a new `qa/` suite
that follows the journey contract of `qa/runner/README.md` without the in-process exception;
journey 3 joins `desktop-nightly` on the signed release and reports `blocked` (exit 77) off
macOS. Only `given`/`channel`/`readback`/`status`/`suite`/`source` of the catalog entries change;
the criteria stay. Nothing under `apps/`, `packages/` or `scripts/` changes.

## Part plan

| Part | Journeys (AC) | Files | Tested by |
|---|---|---|---|
| 1 | `desktop-personal-on-installs-browser` (AC-3, AC-4) | `qa/desktop/nightly/{journeys,run,provenance,personal_browser}.py`, catalog, generated spec | `qa/desktop/nightly/test_personal_browser.py`, `qa/runner/qa14476.test.ts`; `local.py` exits 77 off macOS |
| 2 | `desktop-chat-names-desktop-offline` (AC-1, AC-4) | `qa/desktop-chat-blackbox/` (launcher, fake OpenAI endpoint, desktop sign-in, runner host, verdicts), main subject asset `subkit-desktop-runner.cjs` in `qa/runner/adapters/subject.ts`, catalog | pure verdict tests; live `bun qa/runner/cli.ts run --target main --only desktop-chat-names-desktop-offline` on the job's PostgreSQL |
| 3 | `desktop-chat-payment-still-waits-for-owner` (AC-2, AC-4) | same suite: vault card, fake agent-browser CLI, payment readback | pure verdict tests; live run as in part 2 |

## Part 1: journey 3 in desktop-nightly

The nightly DSL (`qa/desktop/nightly/journeys.py`) gets one journey with `signin_fixture=True`
(bundled Engine sign-in fixture of #1566) and a new flag `device_readback=True`:

- Phase 0 signs in through the browser (`SIGNED_IN`); the continuation on the same process waits
  for "Device registered", opens Settings › Local capabilities › Manage, switches on
  "Let chat and tasks use this Mac", opens the Websites tab and adds nothing.
- While the app keeps running, `run.py` calls `personal_browser.await_device` (bounded by
  `DEVICE_READBACK_SECONDS` = 240 s and the journey deadline): it polls `GET /v1/devices`
  (`scope=all`, falling back to the caller's own devices on 403) with `QA_SIGNIN_READBACK_KEY`
  until the device enrolled during this journey reports `browser` in `capabilities.personal` and
  the app data folder holds `browser/**/chrome-<version>` with files. The readback is written to
  `http-readback.json`.
- `check_personal_browser` judges, independent of the app window:
  1. the runtime is installed under the app data folder (a `chrome-*` directory with files, no
     leftover `chrome-download*`);
  2. no website is allowed: `local-allowances.json` `sites` is empty **and** the device's
     `allowance_counts.site` is 0 (criterion 1, "zero allowed websites");
  3. the device reports `browser` under `capabilities.personal` (criterion 2).
  An unreadable API or no device enrolled in the run window is a `harness_gap`, never a pass.
- Without `QA_SIGNIN_READBACK_KEY` the journey is skipped like the other HTTP-readback journeys.
- `personal_browser.py` joins `HARNESS_FILES` (provenance).

## Part 2: journey 1 in the black-box suite `launcher-qa14476-desktop-chat`

`kind: "receipt"` (writes `cases.json` and `teardown.json`), platform `linux-x64`, subject `main`,
command `bash qa/desktop-chat-blackbox/local.sh <evidence>`. It is a receipt suite on
`qa/lib/launcher.sh` because the real runner talks to the Engine on its own: the launcher's
request-by-request Engine-log check would count every runner request as unexpected.

| File | Role |
|---|---|
| `local.sh` | Release pin as the reservation, `qa_launcher_begin`, PostgreSQL readiness (77), `release.py download subkit-desktop-runner.cjs` (digest from the signed subject, 77 when the subject has none), `qa_launcher_start_engine` (local workspace mode, external PostgreSQL), `journey.mjs`, teardown by the launcher |
| `journey.mjs` | Shell: owner's local session (`product-journey.mjs`), model settings over `PUT /v1/settings/llm.*`, runner enrollment (`POST …/v1/devices/runner/enroll`, Ed25519 key), runner host, chats, SQL readback on `subkit.device_runners` |
| `runner-host.mjs` | Loads the runner bundle outside Electron with a `process.parentPort` shim and plays the Desktop main process (`start` config, `sign_assertion`, `idle_query`); prints the runner's messages as JSON lines |
| `model.mjs` | Scripted OpenAI-compatible endpoint (`/v1/models`, `/v1/chat/completions`, stream and non-stream); records every request body |
| `cases.mjs` | Pure core: `requestView`, `turnRequest` (the request with a tool palette that carries the prompt), `offlineNote`, `offlineChecks`, `judge`, `receipt` |

Main subject asset: `qa/runner/adapters/subject.ts` builds `subkit-desktop-runner.cjs` with the
Desktop's own `apps/desktop/scripts/build.ts --production` (the `dist/runner.cjs` the app forks) and
signs it in `SHA256SUMS` like every other main asset. Optional: a failed build leaves only this
suite blocked. Releases ship no such asset (DMG and EXE only), so the suite runs on `main`.

Journey 1 steps and readback (criteria unchanged):

1. Enroll and start the runner; wait for its `connected` state and the first heartbeat (SQL).
2. Control: the person asks in the Cockpit chat (`x-subkit-client: cockpit`) while the runner is
   online; the turn's model request must offer device tools (`browser_*`, `computer_*`, `files_*`),
   so "no device tool" cannot pass on a palette that never has any.
3. Stop the runner (`shutdown`, like quitting the app); move `last_heartbeat_at` back one day (SQL,
   the given) and read it back.
4. Ask "Open amazon.de on my Mac."; from the turn's recorded model request: no device tool
   (criterion 1); the text holds the sentence that says SubKit Desktop is offline and the fix
   "open SubKit Desktop" (criterion 2).

## Part 3: journey 2 (next run)

`browser_pay` needs a page read by the device (`browser_snapshot` through the runner's
agent-browser CLI, `agent-browser mcp call <tool> - --tools all`, JSON on stdin and stdout), a card
in the device's vault (reported by the runner, `RunnerConfig.vault`) and an allowed shop origin.
Plan: a `qa/` fake agent-browser CLI serving a synthetic checkout page, a scripted model that calls
`browser_snapshot` then `browser_pay`, and readbacks of the payment row (`subkit.vault_payments`),
the pending confirmation and the runner's messages (no fill command reaches the device without the
owner's code).
