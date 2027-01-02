# QA-14525 design

All work stays under `qa/`, plus this note. One launcher suite on `qa/lib/launcher.sh`:

| Suite | Harness | Engine | Journeys |
|---|---|---|---|
| `launcher-qa14525-cockpit` | `qa/cockpit/qa14525/` | server mode, subject CLI, Chromium | all four |

## Components

- `local.sh`: the QA-14484 launcher shell (readiness with a blocked receipt and exit 77, release pin, CLI, Engine,
  Engine-log check of QA-14475, teardown).
- `cases.mjs`: ids, criteria and one pure verdict per journey, `judge*(observation) -> { status, expected, actual? }`.
- `notes.mjs`: the scripted chat model and the notes receiver of journey 2 on two loopback origins. `nextMove(body)` is
  pure; the wire format is reused from `qa/cockpit/qa14516-web-watcher/provider.mjs`.
- `journey.mjs` (shell): HTTP, Chromium and CLI; writes `attempt.json` and the evidence.
- Reused: `startIssuer({ browserLogin })` of `qa/lib/oidc-issuer.mjs` for the local OIDC sign-in.

The exploratory sources (`chat-package23/r3.mjs`, `chat-consent/shift-updates.mjs`, `clipper-managed/journey.mjs`,
`cli/restore-current/journey.mjs`) need Docker or a launcher of their own and also run sibling journeys. They stay as
they are and are the starting point.

## Inputs and triggers

- Selection: `selectedCases` in `qa/runner/core/plan.ts` turns `--only <id>` into `selectedCases` of the reservation,
  which `local.sh` passes on as `QA_ONLY`. The nightly run selects `status: automated`.
- Clipper archive: `subkit-clipper.zip` is an asset of the main subject (`qa/runner/adapters/subject.ts`), its digest is in
  `release.json`.
- SubKit offers a personal rule after the same action was confirmed twice in the chat (`when-subkit-asks.en.md`,
  `OFFER_AFTER_APPROVALS` in `apps/engine/src/conversations/approval-rules/store.ts`). Journey 2 goes that way.

## Where the expectations come from

- `tasks.en.md`: a run works in its own conversation; open it with **Runs** and **Open conversation**.
- `when-subkit-asks.en.md`: "Renewing sets the rule to 90 days from now", only in a browser session, recorded as
  `tool_approval_rule.renewed` under the person's name.
- `web-clipper.en.md`: the CLI copies the active profile's address, `--engine-url` replaces it, `--dir` installs to
  another folder; on an update the engine address stays.
- `maintain-sources-skills-and-files.en.md` and the OpenAPI of the restore: the current version answers
  `409 current_version`; an earlier state becomes current again as a new version.

## Decisions

- One suite: all four need the same server-mode Engine with invited members.
- Journey 1: the member has one ordinary conversation, so the list must show exactly one row, before and after the run
  conversation was opened. A run conversation under another title would add a row.
- Journey 2: saving a rule also sets 90 days. The renewal therefore happens measurably later, and the new expiry must be
  90 days after the click, not merely 90 days long.
- Journey 3: before the update an installed file is made stale. An update that changes nothing cannot pass for one that
  keeps the address.
- Journey 4: the reader downloads in a browser session, because an API-key download waits for an Egress approval.

## Tests

- `qa/runner/qa14525.test.mjs`: registration and `--only` selection (AC-1 to AC-5), English text with the spec's
  criterion, every verdict with one fault per checked behaviour, the scripted model.
- `qa/runner/qa14525-prerequisites.test.ts`: missing PostgreSQL, object storage or Chromium gives a blocked receipt and
  exit 77.
- Live proof: `bun qa/runner/cli.ts run --target main --only <id>`.

One part.

## Result on main

All four journeys `passed`, as a suite and one by one with `--only`. Every request and execution the harness claims is in
the Engine log, and the teardown leaves no process or table behind. Without PostgreSQL the runner reports `blocked`.
