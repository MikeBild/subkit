# QA-15: journeys from "Reference: desktop app, rules, schedules and problem reports"

Spec: `features/QA-15-docs-reference-desktop-rules-schedules/spec.md`. Written before any QA-15 code.

Source chapter: `apps/engine/src/http/reference/reference-desktop-rules-schedules.en.md` at the commit of
`qa/coverage/release-pin.json` (v13.4.0 at build time; read from the pin file, never hard-coded in a
harness). Lines 9 to 36 (the sections "Reference: desktop app, rules, schedules and problem reports"
and "Routes") are identical to the v13.2.0 copy the spec names; the cited line numbers hold.

Shared parts: `qa/lib/launcher.sh` (thin `local.sh`), `qa/lib/product-journey.mjs` (`createJourney`:
owner local session with its browser cookie and CSRF token, owner API key, independent admin reader
with its own key, `prefix()` for the Cockpit session's API path (added by QA-15), `runJourney`, `flipped`, `finish`), `qa/lib/verify-log.py`. One small shared module
for doc-chapter journeys, `qa/lib/doc-journey.mjs` (hashed by the launcher like the other shared files): the chapter URL at
the pinned commit, `doc_source`, the system account with its own key, and the row helpers
(`firstDeviation`, `itemsOf`); each journey keeps its own pure `rows` and `decide`. Database from `QA_EXTERNAL_DATABASE_URL`; no external account.

## Journeys

Persona labels come from `qa/coverage/persona-role-map.v1.json` (no new label needed).

| id | persona | goal | action | expected (quoted) | kind | why not a duplicate |
| --- | --- | --- | --- | --- | --- | --- |
| J1 `person-files-problem-report-only-from-browser-session` | Workspace member | A problem report reaches the workspace inbox only when the person files it signed in in the browser; a script with the person's API key or a system account cannot file one in their name | `POST /v1/feedback` (kind `bug`, own marker each) with the person's API key, then with a system account's key, then from the person's Cockpit browser session; the admin reader lists the feedback inbox with its own key | Routes, line 28: "`POST /v1/feedback` \| A person in a browser session \| Files a report in the workspace inbox." Line 36: "Routes that need a browser session answer other callers with `403 human_confirmation_required`." | justified rejection | The catalog's feedback entries (`cockpit-member-submit-feedback-and-reopen-with-consent`, `feedback-offline-queue-authored-time-attachment-exactly-once`, the `signed-out-feedback-*` and `anonymous-feedback-*` cases) all file from a browser or the signed-out form; none sends `POST /v1/feedback` with a bearer key or a system account and none expects `human_confirmation_required` for a report. The only `human_confirmation_required` entry (`intake-curator-requires-cockpit-session-for-publishing`) is about publishing a proposed source. |
| J2 `system-account-is-refused-personal-setup-and-approval-rules` | Workspace administrator | An integration running as a system account can neither read nor change anyone's setup choices or approval rules, while the person keeps theirs | The person states a standing rule in a chat ("From now on always save the connector draft <slug> without asking."); a loopback model on 127.0.0.1 (no external account) answers with `propose_approval_rule`, so the engine offers a real rule of the person. With a system account's key: `GET` and `PUT /v1/identity/me/setup` (`first_job` marker), `GET /v1/approval-rules`, `POST /v1/approval-rules/{id}/dismiss` on the offered rule; the person stores it in the browser (`accept`); then the system account's `DELETE /v1/approval-rules/{id}` on the now active rule; the person's key reads the rule before and after each refused write; control: the person's API key stores `first_job` with `PUT /v1/identity/me/setup` and lists `GET /v1/approval-rules`; the person's browser session reads the setup back; the admin reader reads `user.setup_updated` from the audit log | Line 36: "“A person” means a user account, not a system account. A system account gets `403 person_required`." Lines 21 to 23, 25, 27: `GET`/`PUT /v1/identity/me/setup`, `GET /v1/approval-rules`, `dismiss`, `DELETE` are "A person". Line 22: "Stores setup choices." Audit actions: "`user.setup_updated` \| A person changed their setup choices." | justified rejection | The 20-odd `http-setup-*` entries change setup as a person; `chat-composer-member-can-stage-while-system-principal-cannot` refuses a system account for a chat attachment. No entry sends a system account to the setup or approval-rule routes, and no entry reads approval rules at all. Different goal from J1 (personal settings, not filing a report) and a different refusal code. One journey: the five refused calls are its data set (same caller, same promise). |
| J3 `member-cannot-read-schedule-history-of-a-colleagues-task` | Workspace member | A member sees the schedule history of their own scheduled task but never that of a colleague's task, so the colleague's runs, skips and holds stay private | The workspace owner and a member each create a weekly task (`schedule_cron`) with their own key; the member reads `GET /v1/tasks/{id}/schedule-occurrences` of the owner's task, then of their own; the owner reads their own task's history; the admin reader reads the owner's task with its own key | Routes, line 20: "`GET /v1/tasks/{id}/schedule-occurrences` \| `task:read`, and the task must be visible to you \| Schedule history of a task, newest first." Schedule history: "The answer is `{items, next_before, next_before_id}`." The chapter names no refusal code, so the refusal is fixed as: HTTP 403 or 404 and no `items` in the answer. | justified rejection | The schedule-history entries of the catalog (`operator-paginates-schedule-history-across-equal-due-times`, `operator-queries-schedule-history-with-iso-8601-offset`, `workflow-schedule-history-coalesces-same-held-reason`, `task-due-start-waits-for-open-run-and-catches-up-after-stop`) read a history their own caller may see; none asks for the history of a task that is not visible to the caller. Different goal and caller from J1 and J2. |
| J4 `person-signs-in-to-desktop-app-by-confirming-in-browser` | Desktop user | The person signs SubKit Desktop in by confirming the request in the browser where they are already signed in, and the app ends up with its own Cockpit session as a desktop device of that person | The desktop app opens `GET /v1/identity/desktop-login/start` (PKCE S256, `subkit://callback`, chosen `state` and device); the person's signed-in browser session (signed in on the normal Cockpit with their API key) opens `GET /v1/identity/desktop-login/confirm` and posts the decision `approve`; the app sends the returned code with its verifier to `POST /v1/identity/desktop-session` without a cookie; the app's new session reads `GET /v1/cockpit/installations` and `whoami`; the person's browser session lists its installations; the admin reader reads the audit log with its own key | Routes, line 29: "Starts a desktop sign-in and redirects to the confirmation page." Line 30: "`GET` and `POST /v1/identity/desktop-login/confirm` \| The person in the browser \| Shows the confirmation page and takes the decision." Line 31: "`POST /v1/identity/desktop-session` \| The desktop app, without a cookie \| Exchanges the sign-in code for a Cockpit session." Line 32: "`GET /v1/cockpit/installations` \| A session of the Cockpit: browser, installed web app or desktop device \| Returns `installations` with every installation of the person." | success | The desktop entries of the catalog (`desktop-http-raise-minimum-and-refuse-older-signin-without-restart`, `desktop-http-toggle-development-callback-without-affecting-production-callback`, `desktop-http-descriptor-discloses-sign-in-request-metadata`, `clipper-desktop-http-download-metadata`) stop at the start redirect, the descriptor or a refused start; none confirms the request in the browser, exchanges the code and uses the resulting desktop session. The `desktop-*` nightly journeys drive the packaged app against a fixture server, not this HTTP sign-in of the signed Engine. Different goal from J1 to J3 (a completed sign-in, not a refusal). |

Row J3 was replaced before its first run: the first draft (a report refused with `409 report_id_taken`,
then filed under a new id) rests on the section "Problem reports", which this spec leaves out of scope.

### Not built, and why

- **Success kind** (added in rework round 1 as J4). The first draft had no success journey; the
  acceptance pointed out that the completed desktop sign-in (lines 30 and 31) is not in the catalog.
  J4 covers it. Storing (`accept`, line 24) an offered approval rule is now J2's control step (a
  loopback model offers the rule through `propose_approval_rule`, see part 2 of the rework plan
  below); the rule is the data set of J2's refusals, so it is not a journey of its own. Renewing
  (line 26) stays out: it is one more browser call on the same rule, a single assertion in the sense of
  `docs/quality-criteria.md`, Admission.
- **Recovery kind.** The Routes table documents who may call a route and what it does, not a
  recovery path. The recovery candidates of the chapter (`409 report_id_taken` and the replay of
  `client_request_id` for problem reports, `409 approval_rule_wrong_state`) are documented only in the
  sections "Problem reports" and "Approval rules", which are out of scope for this spec; the replay
  is also covered by `feedback-offline-queue-authored-time-attachment-exactly-once` and
  `anonymous-feedback-retry-after-lost-acceptance`. J1 to J3 are justified rejections, each with a
  positive control; J4 is the success.
- **Desktop sign-in start alone** (line 29): `desktop-http-raise-minimum-and-refuse-older-signin-without-restart`,
  `desktop-http-toggle-development-callback-without-affecting-production-callback` and
  `desktop-http-descriptor-discloses-sign-in-request-metadata` already drive `GET /v1/identity/desktop-login/start`;
  J4 uses the start only as the first step of the completed sign-in.
- Line 12 (names of the task-oriented chapters) is navigation, not a journey.

Expected values are fixed above before the first run. A deviation is a truthful `failed` with its
first deviating row; it is never loosened.

## Evidence (AC-3)

- Action on the product surface: Engine HTTP with the stated caller (person's API key, system
  account key, the person's Cockpit browser session through `/cockpit/i/<installation>/api`).
- Independent reads: (1) the Engine log through `qa/lib/verify-log.py` (every claimed call with its
  status inside the run window); (2) J1: the feedback inbox `GET /v1/intake/items?category=feedback`
  and `GET /v1/intake/items/{id}` with the separate admin reader's key (only the browser report's
  marker is present, exactly once, the refused markers absent); (3) J2: the person's own `GET /v1/approval-rules` around each refused write (the same rule with the same `state`, `decided_at` and `revoked_at`: offered after the dismiss, active and unrevoked after the `DELETE`), the audit log `GET /v1/audit-log?action=user.setup_updated` with the admin
  reader's key (exactly one entry, from the person's control, none from the system account) and the
  person's browser session reading `GET /v1/identity/me/setup` (the control's `first_job`, never the
  system account's marker); (4) J3: the owner's own read of the same task's history (200 with
  `items`, so the refusal is not a missing route) and the admin reader's read of the task (its owner
  is the colleague, so the negative control really excludes the member). (5) J4: the desktop app's new session reads its own installation (`kind: desktop`) and `whoami` (the
  person), the person's browser session (a separate cookie) lists the same installation, and the admin
  reader finds the completed desktop sign-in for that installation in the audit log. The response of the refused or filing call is recorded, never the verdict alone.

## Mutation check (AC-4)

Each journey's verdict is a pure `decide(observed, expectation)` over fixed rows. `test_mutation.py`
feeds the observations of a real run (`fixtures/<id>.json`) with the own and the flipped expectation
(J1 refused → accepted, J2 refused → accepted, J3 hidden → visible, J4 signed-in → refused) and asserts `passed` and `failed`,
plus single-row mutations of each recording. `QA_FLIP_EXPECTATION=1` flips the expectation inside a
live launcher run.

## Bulk retest and admission (AC-6)

As for QA-5 (`qa/exploratory/product-bearer-tokens/design.md`, "Bulk retest and admission"):
`launcher_units()` finds each `local.sh` by its folder as `launcher-<id>`, `new_launcher_rows()`
queues the id declared as `export const ID` with kind `new`, and `auto_admit.py` admits it from the
run's own result row. `source_proof` carries the chapter URL at the pinned commit with its line and
`section`, so the coverage map cites it after admission; the row also carries `doc_source`
(`{chapter: "reference-desktop-rules-schedules", section: "routes", line}`). The factory does not edit
the reviewed journeys file.

## Rework round 1: findings and part plan

The acceptance of `119a7087` returned three findings. The plan had two parts; both were done in the
same run, each ending with green checks.

| part | finding | change | tested by |
| --- | --- | --- | --- |
| 1 | S-12: a refused schedule-history answer with a non-array `items` passed | J3's row "no items" now fails on any `items` field in the refusal | `test_mutation.py` (object and `null` `items`) |
| 1 | S-1: no success journey | J4 above: completed desktop sign-in (lines 29 to 32) | live launcher run, flipped run, `test_mutation.py` with the recorded fixture |
| 2 | S-5: dismiss and `DELETE` of J2 hit an unseeded id and no state was compared | J2 first gets a real offered rule: the loopback model fixture of `chat-user-reviews-stdio-command-before-start` calls the same bound write tool in two chat turns, the person approves both by hand (`noteApprovedAction`), so the engine offers a rule. The system account's dismiss and `DELETE` then target that rule; the person's `GET /v1/approval-rules` before and after each refused write must show the same rule unchanged (`state: offered`, `decided_at`, `revoked_at`). The model fixture uses `propose_approval_rule` (one chat turn with the person's own standing words, `approval-rules/spoken-rule-tool.ts`), which offers the rule directly; this replaced the two hand approvals of the plan. On v13.4.0 the rule was offered, stayed `offered` after the refused dismiss, became `active` when the person stored it in the browser, and stayed `active` and unrevoked after the refused `DELETE` | live J2 run, `test_mutation.py` cases: rule list empty, rule dismissed, rule revoked |
