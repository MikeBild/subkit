# QA-14526 design

All changes stay under `qa/`, plus this note and the lower German-text budget the translation frees
(`.factory/rules.md`). No product code changes.

One launcher suite, `launcher-qa14526-cockpit`, in `qa/cockpit/qa14526/` runs both journeys on one server-mode Engine.

## Components

- `local.sh` (shell): the QA-14489 launcher shell. `qa/lib/launcher.sh` starts the signed Engine from the release pin,
  isolates and tears it down; the QA-14473 readiness probes and the Chromium check write one blocked verdict per selected
  journey and exit 77. The signed CLI is prepared only for journey 1.
- `journey.mjs` (edges): bootstraps a synthetic workspace, performs the steps, writes `attempt.json`.
- `cases.mjs` (pure core): the criteria, `judgeStaleLogo(observation)`, `judgeActivatedSetting(observation)`, and
  `cliLogoRequests(log, since)`, which reads the CLI's own requests from the Engine log.
- Engine-log check: `qa/cockpit/qa14475/verify.py`, unchanged.

The exploratory `qa/cli/stale-logo/` is the starting point of journey 1. It needs Docker and a published signed release,
so it cannot run against `main`; it stays as it is.

## Inputs and triggers

- Selection: `selectedCases` (`qa/runner/core/plan.ts`) puts `--only <id>` into the reservation that `local.sh` reads.
- Logos: `qa/exploratory/branding/{light,dark}.jpg`, two different JPEG files.
- CLI requests in the Engine log: the CLI sends trace ids that start with `cli-` (`apps/subkit/src/engine-client.ts`).
- Cockpit: **Settings** › **Advanced settings** › **AI models**; one Save sends `PATCH /v1/settings` and then
  `POST /v1/settings/revisions/{revision}/activate` (`apps/cockpit/src/features/settings/api/settings-save.ts`).

## Journeys and the independent readback

Expectations: the spec's criteria, `cockpit-branding.en.md` (logos are stored as a still PNG of at most 512 pixels per
edge; reads are bound to the revision; `--revision <n>` is optional) and `settings.en.md` (`llm.context_1m`, default
`false`).

1. Stale logo: the owner publishes a logo, the CLI exports it, the owner publishes another one. The CLI asks for the
   obsolete revision with the same destination, then for the current one. Read back: file hashes, an invited member's own
   HTTP downloads, the status of each CLI request in the Engine log, the logo in the member's installed Cockpit
   (`BrandingWordmark` in `apps/cockpit/src/app/shell.tsx`; the browser rail holds the workspace switcher instead).
2. Activated setting: the administrator turns the switch on in the Cockpit and saves. A second administrator reads
   `llm.context_1m` and the runtime revisions over HTTP before and after; the reloaded Cockpit must show the switch on.

## Tests

- `qa/runner/qa14526.test.mjs`: registration and `--only` selection (AC-1 to AC-3), English text with the spec's
  criterion, one fault per checked behaviour for each verdict, and exit 77 with blocked verdicts without a database.
- `qa/runner/chromium-readiness.test.ts` also covers the new launcher.
- Live proof: `bun qa/runner/cli.ts run --target main --only <id>`.

## Decisions

- One suite: both journeys need the same Engine and Chromium.
- Cockpit navigation by clicks instead of a deep link to the setting, because that is how an administrator gets there.
- The setting is never written over HTTP, so a passing readback can only come from the Cockpit's save.

One part.

## Result on main

Both journeys `passed`; every HTTP call the harness claims is in the Engine log.
