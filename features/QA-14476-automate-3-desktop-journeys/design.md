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

## Part 2 and 3: black-box chat suite (next runs)

- Engine: `qa/lib/launcher.sh` (`qa_launcher_begin`, release pin, `qa_launcher_start_engine`) in
  server mode with `LLM_PROVIDER=openai` and `OPENAI_BASE_URL` pointing at a scripted `qa/` fake
  OpenAI endpoint that records every request (tool list, messages).
- Person and device: the HTTP desktop sign-in of
  `qa/exploratory/person-signs-in-to-desktop-app-by-confirming-in-browser/journey.mjs` gives the
  person a desktop session; the suite enrolls a runner key (`POST /v1/devices/runner/enroll`).
- Runner: the real `runRunner` bundle from the subject's assets: for `--target main` a new main
  asset `subkit-desktop-runner.cjs` built by `apps/desktop/scripts/build.ts` (the file the DMG
  ships as `dist/runner.cjs`), for a release `dist/runner.cjs` extracted from the DMG's
  `app.asar`. The suite hosts it with a `parentPort` shim that plays the Desktop main process
  (start config, `sign_assertion`, `idle_query`) and the `qa/` fake agent-desktop helper.
  No runner asset or no extractor → the journey is `blocked`, exit 77.
- Readback: the fake endpoint's recorded tool list and device note, `device_runners.last_heartbeat_at`
  via SQL on the suite's own database, the payment row/state and the runner-to-main messages
  (nothing paid without the owner's code).
