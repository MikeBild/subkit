# QA-14523: Automate 4 http journeys

## Summary

Turn 4 specified http journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/http/<journey>.md`.

## User stories

- As a SubKit maintainer I want the http journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `http-file-finalize-repeat-preserves-content`

- Who: Workspace member
- Given: Synthetic local workspace with two independent member identities.
- When: Exercise a upload lifecycle operation and read it back through an independent workspace identity.
- Read back through: HTTP
- Then:
  - apps/engine/src/http/routes/files.ts:263-273,294-300; apps/engine/src/files/service/intake.ts:304-309. A second finalize reports a conflict after publication and neither changes the content version nor makes the file unreadable.

### 2. `http-setup-connector-suggestions-boundary`

- Who: Workspace member
- Given: Synthetic preferences and independently issued read credential for the same personal record.
- When: Save at the published maximum and attempt an oversized replacement.
- Read back through: HTTP
- Then:
  - A 50-slug service selection round-trips; a 51-slug replacement is rejected and preserves the previous selection.

### 3. `http-setup-first-job-boundary`

- Who: Workspace member
- Given: Synthetic preferences and independently issued read credential for the same personal record.
- When: Save at the published maximum and attempt an oversized replacement.
- Read back through: HTTP
- Then:
  - A 120-character first-job suggestion round-trips exactly; a 121-character replacement is rejected and preserves it.

### 4. `intake-body-edit-rejects-empty-replacement-without-changing-original`

- Who: Intake curator
- Given: Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.
- When: Save a valid body edit then submit an empty replacement.
- Read back through: HTTP on signed Linux Engine
- Then:
  - A valid body edit changes the working body while retaining the original. An empty replacement returns 400 bad_request and leaves the edited record intact.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `http-file-finalize-repeat-preserves-content` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `http-setup-connector-suggestions-boundary` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `http-setup-first-job-boundary` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `intake-body-edit-rejects-empty-replacement-without-changing-original` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
