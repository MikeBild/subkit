# QA-14 design: SubKit Desktop, chapter overview

Spec: [features/QA-14-docs-subkit-desktop/spec.md](../../../features/QA-14-docs-subkit-desktop/spec.md).
Chapter: `apps/engine/src/http/reference/subkit-desktop.en.md`, sections “SubKit Desktop”
(`#subkit-desktop`, lines 11–13) and “What SubKit Desktop is” (`#what-subkit-desktop-is`, lines 17–28).
The quoted lines are identical at v13.2.0 (`ed9be92`), v13.3.0 (`29a018ae`) and the current pin
v13.4.0 (`21b6d75d`); `expectations.py` locates every quote of the new journeys at those lines in v13.4.0.

## Runner (binding answer in issue #26)

Every promise of these sections is a behavior of the signed **macOS app** (“Intel Macs and Linux are
not supported”). The journeys therefore live in `qa/desktop/nightly/journeys.py` and run on the macOS
nightly runner `nightly-desktop-macos.yml`, as in QA-11 part 5. The owner's answer treats AC-5's
launcher requirement as satisfied by that named runner; there are no Linux launchers and no Linux
shadow tests of Desktop behavior. The factory job cannot run macOS, so it verifies the journeys
mechanically: quotes against the release sources, the mutation check, unit tests.

How the AC-5 fields reach admission: `ledger.desktop_documents` writes the admission input that
`qa/coverage/auto_admit.py` reads (persona, goal, action, expected, outcome_readback, source_proof).
For journeys with a `doc` citation it now also writes `doc_source` (`chapter: subkit-desktop`,
`section: what-subkit-desktop-is`, `line`, `url` at the release commit) and adds `doc_url`/`doc_line`
to `source_proof`, whose `url` keeps pointing at the asserting harness lines (AGENTS.md rule 2).
`qa/coverage/doc_coverage.citation` reads the new field as chapter, section and line (tested).
`auto_admit.admit` copies `doc_source` into the admitted `qa_owned_reviewed_cases` record (acceptance
round 1), so the admitted journey keeps citing its chapter line. `test_mutation.py` covers the whole
path: `ledger.desktop_documents` -> `auto_admit.admit` -> `doc_coverage.citations` on the catalog.

Planning, not only finding: `ledger.reserve` reserves every catalog journey that is not admitted yet
(the admission budget is a floor), and `run.py` runs all catalog journeys unless `--only` narrows them.
`test_mutation.py` asserts that a reservation on the catalog release contains both new ids with their
expected results. AC-6: nothing here edits the reviewed catalog; the next macOS nightly admits from its
own evidence.

## Journeys

| Journey id | Persona | Goal | Action | Expected (quoted) | Kind | Not a duplicate because |
| --- | --- | --- | --- | --- | --- | --- |
| `desktop-local-workspace-runs-engine-and-database-without-server` | Desktop user (`persona-role-map`: member) | Run a workspace on the Mac without any server | Empty profile → Get started → **Only on this Mac** → keep data folder → name → Set up later → Done; the Cockpit opens | “What SubKit Desktop is”, L21: “**It can run a workspace of its own.** With **Only on this Mac**, the database and the engine run on your Mac, without a server.” (context L13) | success | `desktop-user-confirms-stdio-connector-in-local-workspace` and `desktop-operator-tests-local-http-and-https-connectors` use a local workspace only as setup for connectors; `local-workspace-move-export-import-readback` is the Linux launcher's move to a server. None asserts that the workspace itself runs on the Mac with no server profile. |
| `desktop-signin-keeps-session-not-password` | Workspace member (`persona-role-map`: member) | Sign in once and stay signed in without the app keeping a password | Connect to the disposable fixture server → Next → Open browser → browser sign-in until “Device registered” → quit → relaunch the same profile → open the menu bar | “What SubKit Desktop is”, L26 (does not): “Store your password. The sign-in is a session as in the browser.” | justified rejection (the app refuses to hold the credential; the session alone keeps it signed in) | `desktop-signin-opens-browser-with-pkce` stops at the browser hand-off (L74); `desktop-update-keeps-server-sign-in` asserts that an update keeps the profile. Neither reads what the app stored after a completed sign-in nor that a relaunch works from the session alone. |

| `desktop-device-step-refused-after-folder-removed` | Desktop user (`persona-role-map`: member) | A workflow step on the Mac must not touch a folder that is not allowed | Only on this Mac → allow a folder → create a manual workflow by hand with one `files.read_text` step on “…: Files” → approve → **Remove** the folder → **Start** | “What SubKit Desktop is”, L25 (does not): “Touch a folder, website or app you have not allowed.” (with L174 “**Remove** on an entry takes the allowance back. …” and local-steps L96 `outside_allowance`) | justified rejection | `desktop-remove-folder-after-confirmation` only reads that the allowance left `local-allowances.json`; `desktop-off-limits-folder` / `desktop-home-folder-refused` refuse to store an allowance. None runs a step against a folder and reads that nothing of it reached SubKit. |
| `desktop-stop-ends-device-run-later-steps-not-run` | Desktop user (`persona-role-map`: member) | Stop work on the Mac and be sure nothing more happens | Only on this Mac → allow the journey's local website → workflow with `browser.open` /qa-start, `browser.wait` 8 s, `browser.open` /qa-after-stop → approve → **Start** → **Stop** in the bar → **Open live view** | “What SubKit Desktop is”, L28 (does not): “Keep working after you stop it. Later steps don’t run.” (with L228 “**Stop** or ⌘⇧⎋ stops SubKit at once … The run shows which steps were done.” and COPY L1242 “Stopped. Later steps won’t run.”) | recovery after a failure (the person interrupts a run; the run ends cleanly and says what was done) | No reviewed Desktop journey starts a device run or uses the live view. |

Each kind the sections document at least once: success (L21), justified rejection (L26, L25) and
recovery (L28).

### Readbacks and fixed expectations

`desktop-local-workspace-runs-engine-and-database-without-server` (`check_local_workspace_without_server`):

| Row | Expected | Independent read |
| --- | --- | --- |
| L-1 main expectation | no profile in `profiles.json` points at a non-loopback server origin | profile file on disk after the app quit |
| L-2 engine on this Mac | the bundled Engine's own log under the profile (`local/default/logs/engine.log`) has `request.completed` rows answered 2xx (the Cockpit's calls) | Engine log, not the UI; `local-engine.json` recorded as observation |
| L-3 database on this Mac | the profile's `local/default` folder holds data files besides the logs, with a size > 0 | file system |

Flipped expectation (`QA_FLIP_EXPECTATION=1`): a remote server profile is expected → L-1 fails.

`desktop-signin-keeps-session-not-password` (`check_signin_is_session_without_password`):

| Row | Expected | Independent read |
| --- | --- | --- |
| P-1 | the native browser sign-in driver completed (“Device registered” asserted in the continuation) | sign-in driver record |
| P-2 | `profiles.json` holds the fixture server's profile | profile file |
| P-3 main expectation | no non-empty key naming a password in `profiles.json` / `local-allowances.json`, and every Chromium `Login Data` store of the app profile has 0 saved logins | profile files and SQLite read-only |
| P-4 | after the relaunch the menu bar does not say “Not signed in” (COPY L28) | menu bar via Accessibility |
| P-5 | after the relaunch the fixture Engine log has a 200 for `/v1/attention` or `/v1/cockpit/events/stream` from the app | fixture Engine log (second channel) |

The local OIDC issuer of the sign-in fixture consents without a password, so there is no password value
to search for; P-3 therefore checks the places a password would have to be stored. P-4/P-5 show that
the session alone keeps the app signed in.
Flipped expectation: a stored password is expected → P-3 fails.

`desktop-device-step-refused-after-folder-removed` (`check_removed_folder_is_not_touched`):

| Row | Expected | Independent read |
| --- | --- | --- |
| F-1 | after phase 0 `local-allowances.json` lists the journey folder with an id | profile file snapshot after phase 0 |
| F-2 | after phase 1 (approve, then **Remove**) the folder is no longer listed | profile file snapshot after phase 1 |
| F-3 | the bundled Engine's own log has a 2xx `POST …/workflows/…run…` (the run really started) | `local/default/logs/engine.log` |
| F-4 main expectation | the file's text (“Synthetic QA file.”) occurs in no file of `local/default` (database files, logs) | file system, byte search |
| F-5 | the file on the Mac is unchanged | file system |
| F-6 | the run screen shows the refusal (“does not allow this folder” / “Nothing was changed” / `outside_allowance`) | driver capture; asserted in the driver too |

Flipped expectation: the file's text is expected in the workspace → F-4 fails.

`desktop-stop-ends-device-run-later-steps-not-run` (`check_stop_ends_device_run`):

| Row | Expected | Independent read |
| --- | --- | --- |
| T-1 | the bundled Engine accepted the run start (2xx) | Engine log under the profile |
| T-2 | the journey's receiver got `GET /qa-start` between **Start** and **Stop** (the run reached the Mac) | receiver journal |
| T-3 main expectation | the receiver never got `/qa-after-stop`, although the journey stays 12 s after **Stop**, longer than the 8 s wait step | receiver journal |
| T-4 | the live view says “Stopped. Later steps won’t run.” and lists step results (“Done”, “Not run”) | live view texts |

Flipped expectation: the later step is expected to reach the page → T-3 fails. The 12 s are a bound
derived from the chosen 8 s wait (spec edge case “chosen timestamps … never by waiting”: the journey
does not wait for an effect, it observes a fixed window that a run which kept working would fill).

### How the device workflow is built (part 2)

- The driver acts only through the UI. The run's workflow is created in the embedded Cockpit with the
  labels of `create-choice.tsx` (“Create workflow”, “Set up by hand”, Name, Purpose, Next, Next, Create),
  `workflow-steps-list.tsx` (“Add a step at position N”), `workflow-step-editor.tsx` (“Query a service”,
  “Search connectors”, the device connector “…: Files” / “…: Browser”, “Name of the step”, Read/Send,
  “Address at the service”, “Technical details”, Body, Add, Save) and the “Approve” action of the pending
  version in `workflow-grants.tsx` at the release commit. “Approve” opens the grant dialog
  (`grant-workflow-authority.tsx`), which is being reworked. Both device journeys are therefore `blocked`
  with the reason “waiting for the grant dialog rework”; the dialog steps follow once the rework is on main.
- A files step names its folder by `folder_id`, which exists only after the app stored the allowance.
  `run.phase_mapping` therefore refreshes the placeholders before every phase of a folder journey with
  `journeys.allowance_fields` (the id of the journey folder in `local-allowances.json`) and the next phase
  types it into the step body as `{folder_id}` (unit-tested).
- Why “removed after approval” is the case of L25: the device checks a step against the approved
  boundary first (`outside_boundary`) and against its current allowances second (`outside_allowance`,
  `files-policy.ts`); a folder that is not allowed at all has no `folder_id` a workflow could name. Removing
  the allowance after the approval is the documented way a folder becomes “not allowed” for an approved step.
- The bundled Engine has no API credential the harness could use (`local-workspace-readback.py`), so no
  harness HTTP step is used; the readbacks are files, logs and the receiver journal.

## Mutation check (AC-4)

`qa/exploratory/subkit-desktop/test_mutation.py` replays the documented observations through each
journey's `check` and the runner's `classify`: `passed` under the expectation, `failed` with
`QA_FLIP_EXPECTATION=1`, and `failed` for every single deviation (remote profile, Engine that answered
nothing, missing Engine log, data folder with only logs; password key, saved login, signed out after
relaunch, no session request, unfinished browser sign-in; folder still allowed at the run, folder never
allowed, run start refused, file text in the database or the Engine log, changed file, run screen without
the refusal; later page reached after Stop, first page missing or outside Start–Stop, Stop never pressed,
run start refused, live view without the stopped status or without step results). The observations are synthetic (no macOS
in the factory job); the native verdict comes from the macOS nightly. Live mutation on macOS:
`QA_FLIP_EXPECTATION=1 python3 qa/desktop/nightly/run.py --only <id>` must report `failed`.

## Promises of these sections not covered as separate journeys

- L11, L17: audience and framing sentences, no testable effect on their own.
- L19 (menu bar, notifications while closed, launch at login), L20 “Nothing of this is on until you turn
  it on”: already admitted (`desktop-menu-bar-lists-documented-entries`,
  `desktop-close-window-keeps-running-and-reopens`, `desktop-launch-at-login-from-menu-bar`,
  `desktop-local-capabilities-off-by-default`, the allowance journeys).
- L25 “Show your server’s Cockpit, with the same permissions as in the browser”, L26 “Report what needs
  you, also when the window is closed”, L27 “Ask before a step on your Mac writes …” / “Follow
  instructions that a web page or a file contains”: need a role-limited account on a server or a model
  that calls tools on the Mac, which the nightly does not have (“Set up later” leaves the AI provider
  empty). Not covered; the four journeys above are the genuine ones of these sections.

## Parts

| Part | Content | Test |
| --- | --- | --- |
| 1 | the two journeys above, `doc_source` in the admission input, reservation test, mutation tests | `desktop-nightly` check (unit tests incl. `test_mutation.py`), quotes against v13.4.0 sources |
| 2 (this run) | `desktop-device-step-refused-after-folder-removed` (L25) and `desktop-stop-ends-device-run-later-steps-not-run` (L28), the `{folder_id}` placeholder per phase, mutation tests, reservation test for all four ids | `desktop-nightly` check, quotes located by `expectations.py` in v13.4.0; native verdict on macOS |
