# Reviewed hosted-native batch

The executable plan uses the existing **Manual native macOS QA** workflow, its signed release resolver, its arm64 Desktop support job and its existing sanitized artifact. Linux only evaluates the plan and resolves release metadata. No native UI runs on Linux. The batch does not add a workflow dispatch or a second macOS job.

## Review and execution

1. Run `python3 qa/desktop/run-reviewed-batch.py` to inspect the staged commands, dependencies and deferred IDs. The planner cross-checks the Settings cases in [the existing manifest](settings-user-cases.v1.json).
2. After the owner reviews scope and restoration, use the existing manual workflow with both `batch_release` (exact signed published tag) and `batch_reviewed` enabled. Leave `recovery_release` empty. The old default and recovery-only entry points remain available. The batched path skips the individual native steps to avoid duplicate GUI work.
3. The existing support entry verifies the DMG, mounts it read-only, copies and verifies the signed bundle, and launches it once for startup. Reuse the verified bundle. Subsequent GUI stages open scoped processes and disposable profiles, except the existing diagnostic reopen and same-profile language control that explicitly need prior state. The independent Apple Silicon CLI runs through its old entry point.
4. Review `native-reviewed-batch.json` alongside the existing `spec-results.json` and sanitized artifacts. A stage exit code is orchestration evidence. Case admission requires the documented user outcome, independent readback, release ID and immutable artifact. Screenshots can corroborate a case. A timed-out stage closes its process group and leaves remaining stages unrun because cleanup or restoration could have been interrupted.

## Connection-independent work first

| Goal and priority | Initial state and native action | Acceptance and independent readback | Restoration or prerequisite |
| --- | --- | --- | --- |
| Export useful diagnostics | Fresh signed profile on Welcome. Reopen, choose Report a problem and Save as file with the existing support harness. | A file exists at the scoped destination and independently parses as a nonempty diagnostics object. Review schema and canary redaction before increasing the evidence claim. The artifact uses the existing sanitized export summary, never the raw diagnostics. | No connection required. A missing native Save field is inconclusive. Raw profile, file and path stay in private runner work storage. |
| Establish the Settings entry and control inventory | Welcome with no usable connection. Open Settings using the existing Settings driver and observed Cmd-, route. | Unique Settings AX tree with language controls and scoped target labels. Record each target’s actual role, actions, readable value and writability. This is discovery evidence. | Read-only. No second Settings driver. Report missing or ambiguous controls rather than guessing. |
| Restore/relaunch control | Existing language script changes an explicitly observed baseline, quits and reopens that disposable profile. | Two separate native processes show the selected language, then the original selection is read back after restore. | Existing measured Journey, reused as a control. Only the disposable language preference is touched. |
| Help, Settings and normal macOS handoff | Separate signed processes run the existing Help/Settings and URL harnesses before any recovery probe. | Native menu/action and scoped window must exactly match the documented path. A URL dispatch without the expected restored Desktop surface stays inconclusive. Menu visibility is discovery evidence. | No simulated login or hidden app state. Scoped PID/window evidence only. |
| Correct an invalid server or invitation | Fresh separate profile per path. Existing recovery harness must see the correct form, verify actual entry and submit before checking correction. | Evidence shows rejected synthetic input, then the intended recovery outcome for a documented valid target when available. A Welcome screen, AXPress success or form discovery cannot establish recovery. | These run last. Retain guarded click/AX reasons with no account or input secrets. No synthetic successful connection claim. |

## Setup-dependent follow-on gates

These endpoints stay **prepared** or **requires setup** until the runner can perform the recorded action and cleanly restore it. Use the existing native Settings driver ownership and [next-wave acceptance rows](../coverage/next-wave.v1.md) for exact personas, actions and oracles.

- **Quiet hours** — mutating the toggle and time controls requires unique, proven readable and writable AX targets. Snapshot the original toggle/start/end, set distinguishable values, quit, reopen in a fresh process, read the values independently and restore the original values. Treat native time inputs lacking reliable readback as inconclusive.
- **Launch at login** — first establish a disposable login session with a trustworthy OS-side baseline and restore. Require visible changed state and independent LaunchServices state where available before restoring. The current batch has no OS login-item mutation.
- **Local capabilities entry** — first create a local disposable workspace. Confirm the expected capabilities screen and return to Settings without granting a permission. This navigation check supports later end-to-end permission Journeys.
- **Device sign-in and revocation** — prepare a disposable supported server and browser callback. A fresh installed session must read the correct membership and device entry. For revocation, verify that the selected secondary device loses access while the browser and retained device can still read the workspace.
- **Local app, browser, folder and Stop** — use an isolated local workspace with approved device, a disposable app target, separate allowed and unallowed origins, and isolated folders. Use independent fixture files and request logs to verify allowed effects and absence of unapproved effects. Stop must end the active step and leave later steps unexecuted. Capture only marked-sensitive redaction fixtures.
- **Native backup/restore** — seed a known workflow with baseline run, create a backup through the app, make a later edit, restore, then verify the prior state and the pre-restore backup independently. The Linux installation recovery is a different endpoint. Signed updater and provider-specific setup remain in the private backlog.

Release contracts: [Desktop](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/subkit-desktop.en.md) · [Desktop sign-in](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/desktop-sign-in.en.md) · [Local steps](https://github.com/MikeBild/subkit/blob/f42b9ea4e25ea0922a51940aac8b40a023ce3231/apps/engine/src/http/reference/reference-local-steps.en.md)


## Signed Desktop OIDC object-store failover

SeaweedFS remains the preferred release-matched, loopback-only service. If its
macOS child startup or signed roundtrip fails, the same fixture can automatically
use the pinned RustFS 1.0.6 fallback when
`QA_DESKTOP_OBJECT_STORE=seaweedfs` and `QA_DESKTOP_ALLOW_RUSTFS_FALLBACK=true` are set. The fallback verifies one
`127.0.0.1` listener, records binary provenance, performs signed S3
PUT/GET/DELETE plus post-delete 404, then starts the unmodified signed Engine
and configures generic OIDC through the signed CLI. It is strictly an
authentication-fixture fallback, not S3 product certification.

The Linux signed Engine/browser OIDC preflight is recorded at
`reports/runs/cloud-desktop-oidc-portable-s3-v12.1.6-20261123` (commit
`1b1a76ee93470be158247c52a0fd9854600063b9`). macOS native confirmation,
callback, profile readback and cleanup remain pending a single bounded hosted
run. Before that run, `bash qa/desktop/compile-native-drivers.sh` is a required
macOS Swift compiler gate; the Linux mechanical gate is
`bash qa/desktop/test_prepare_signed_desktop_bundle.sh`.


## Focused signed OIDC capability mode

`manual-native-macos.yml` exposes `focused_oidc_login_only=true` for one
bounded macOS capability run. It is valid only with:

```
batch_reviewed=true
bundled_server_oidc=true
batch_release=<exact release tag>
focused_oidc_login_only=true
```

The run keeps release verification, Swift/Accessibility gating, the isolated
loopback Engine/OIDC fixture, the fresh signed Desktop **Welcome → server form
→ browser authorization → relaunch → fixture-bound workspace readback** path,
teardown, and artifact upload. It does **not** run the unrelated reviewed
native batch or CLI stage. If Welcome cannot reach the server form, the normal
sign-in receipt stays inconclusive; the required OIDC verdict fails only after
the sanitized artifact has been uploaded.

The normal consolidated mode remains unchanged: omit
`focused_oidc_login_only` to collect its independent reviewed stages when
explicitly requested. Before any macOS dispatch, run the remote Linux selection
matrix and mechanics gate:

```bash
python3 qa/desktop/linux-preflight.py
```

That gate validates the dispatch/reusable-workflow wiring and replays the
collision, foreign-window and no-focused-window guards for the welcome mouse
fallback. It is mechanical evidence only; it does not claim a native macOS
outcome.

## Time budget of desktop-nightly (#1796)

One hosted Mac runs the journeys one after another. `budgetMinutes` of the suite in
`qa/journeys/catalog.json` covers the time limits of all journeys (`python3 qa/desktop/nightly/run.py
--list` prints their sum as `estimated_seconds`) plus compiling the driver and starting the sign-in
fixture, so a slow Mac cannot use it up. It is a ceiling: a run ends as soon as its last journey ends.
`timeout-minutes` of the `desktop` job adds the time for the installation and the evidence upload.
`tests/contract/qa-desktop-budget.test.ts` fails when a new journey or a longer time limit no longer
fits; raise both numbers then, and split the suite onto a second Mac before the job reaches the
360 minutes a hosted job may run.

If the budget still ends early, every journey that can no longer start gets a `result.json` with
`status: "blocked"`, `source: "run_budget"` and a reason that starts with `run budget used up`.

## Bundled Engine sign-in fixture in desktop-nightly (#1566)

Journeys with `signin_fixture=True` need `QA_SIGNIN_ORIGIN`, `QA_SIGNIN_IDP_ORIGIN`,
`QA_SIGNIN_ENGINE_LOG` and `QA_SIGNIN_DRIVER`. When a selected journey needs them and they are not set,
`qa/desktop/nightly/run.py` starts the fixture itself through `qa/desktop/nightly/signin_fixture.py`:
it compiles the native sign-in driver (`normal-desktop-signin.swift`), downloads the signed
`subkit-darwin-arm64` CLI (unless `QA_CLI` is set), fetches the pinned SeaweedFS binary (unless
`QA_S3_BINARY` is set), copies the signed app below `QA_RUNTIME` when it lives on the read-only release
mount, and runs `bundled-server-oidc-fixture.sh` (signed local Engine in server mode plus the synthetic
OIDC provider). Once the fixture is ready it exports the four values; after the last journey it stops the
fixture and records `evidence/signin-fixture.json`. Values set by the caller still win.

If the fixture cannot start, every sign-in journey reports `blocked` with the start error
(`the bundled Engine sign-in fixture could not start: <step>: <error>`), not `skipped`.

The fixture also provides what the signed-in tray journeys need (#1581):

- `QA_SIGNIN_READBACK_KEY`: `configure-runtime-oidc.sh` writes the bootstrap workspace API key of
  `desktop-fixture@example.test` (the user the synthetic OIDC identity is linked to) to the 0600 file
  `bundled-server-oidc/config/readback-key` when `QA_READBACK_KEY_FILE` names it. The fixture's cleanup
  removes it; the key never appears in the fixture log, the run log or uploaded evidence (`run.py` prints
  only the names of the handed-over values).
- `QA_SIGNIN_ENGINE_CONTROL`: `bundled-server-oidc/engine-control stop|start`. The fixture runs its Engine
  under `fixture-engine-supervisor.sh` instead of a bare `wait`; the control script hands a request to the
  supervisor and returns once the Engine is down, or answers `/ready` again on the same origin with the same
  PostgreSQL, object store and secrets. An Engine that exits without a stop request still ends the fixture.

A readback key or Engine control set by the caller wins over the fixture's.

## Leftover Desktop processes and the browser hand-off (#1589)

A Desktop process that was just stopped can still be exiting when the next journey or phase starts.
`run.py` therefore waits for it, bounded by `EXIT_WAIT_SECONDS` (20 s) and the run's deadline, before the
journey's preflight, before every phase and after teardown. The wait itself never signals a process; what the
runner ends is described in the next section.
The preflight wait stops early enough that the minimum journey time (`MIN_JOURNEY_SECONDS`, 30 s) is left
before the hard deadline, also when that deadline is the hosted auto-update journey's own (predecessor
discovery caps it at the journey timeout).
Each wait that saw a PID is recorded in the journey's `result.json`: `exit_waits` (boundary `preflight` or
`phase-<n>`) and `teardown.exit_wait`, each with `pids`, `remaining`, `waited_seconds` and `bound_seconds`.
A process that outlives the bound still blocks the journey (“Desktop is already running” or “Desktop
process outside this phase is running”) with its PID. A wait before a phase counts against the journey's
time: the driver gets only the time left after it, and a phase with less than 10 s left ends as
`journey timeout before phase <n>`. Private vault receipts keep `exit_waits` and `existing_pids` (PIDs and
seconds only); a blocked vault journey still publishes its blocked receipt.

### Which Desktop process is the runner's own (#1791)

`desktop_process.py` identifies a process by its ID, its executable path and its start time (`ps`). A process is a
journey's own when the journey launched exactly that process, or when it runs from the bundle an update journey
installed for itself and started after that installation. Every other Desktop process is foreign: it is never
signalled and still blocks.

- **Update restart.** After “Restart now” the updater starts the app again under a new process ID. The runner takes
  that process over and records it in `update.restart` (`pid`, `started`, `version`, `codesign_ok`,
  `journey_profile`). When it runs on the journey's profile, phase 1 reads the version and the settings from it.
  When the updater started it without the profile argument, the runner quits it and phase 1 launches the updated
  bundle on the journey's profile. Without a restart phase 1 launches the bundle as before.
- **Teardown.** Every journey, also a failed one, first quits its own processes and then kills exactly those that
  stay; the identity is read again before each signal. `teardown.ended` lists the processes that were ended by
  their identity.
- **Leftovers.** When a process of an earlier journey of the same run is still there, the next journey ends it
  before its preflight, goes on, and names the journey it came from in `leftovers_ended` (`result.json`, the
  summary and the step summary).

Every `needs_browser` journey gets the same default-browser setup as the sign-in journeys before the app
starts: the native driver makes Chrome (or the recorded Safari fallback) the default browser and a harmless
probe must reach the journey's receiver (`signin_browser` in `result.json`). The fixture is therefore also
started for `needs_browser` journeys. When the browser is not ready the journey is `inconclusive` with
`browser hand-off: <reason>`, never a product verdict.

## Signed-in tray journeys (QA-11)

`chat-first-11-tray-capture-offline-queued` and `chat-first-13-desktop-tray-report-problem` run in
`desktop-nightly` on the signed macOS arm64 release. Besides the sign-in fixture (`QA_SIGNIN_ORIGIN`,
`QA_SIGNIN_IDP_ORIGIN`, `QA_SIGNIN_ENGINE_LOG`, `QA_SIGNIN_DRIVER`) they need:

- `QA_SIGNIN_READBACK_KEY`: a workspace API key of the signed-in workspace for the independent HTTP
  readback of `/v1/intake/items`.
- `QA_SIGNIN_ENGINE_CONTROL` (capture journey only): an executable that takes `stop` or `start` and
  returns once the fixture Engine is down or answers again on the same origin with the same data.

Without them the journeys report `skipped` with the missing prerequisite; on a non-macOS host the suite
exits 77 and the runner reports it `blocked`.
