# QA-14492: Automate 3 cli journeys

## Summary

Turn 3 specified cli journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cli/<journey>.md`.

## User stories

- As a SubKit maintainer I want the cli journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `cli-revoke-one-key-during-continuous-calls`

- Who: Workspace administrator
- Given: Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.
- When: Poll with a persistent HTTP client, revoke one of two keys via CLI, and repeat reads on the retained socket.
- Read back through: Signed Linux CLI and independent HTTP
- Then:
  - Revocation stops the next requests from an already connected polling client while a sibling credential retains access.

### 2. `cli-route-one-read-to-another-engine`

- Who: CLI operator
- Given: Temporary configuration and two isolated simulated HTTP engines; no real accounts or providers.
- When: Read health with --profile secondary, then start a new CLI process and read health without override.
- Read back through: Signed Linux CLI and loopback HTTP
- Then:
  - A single health read reaches the explicitly selected engine. The next unqualified read reaches the original active engine.

### 3. `cli-run-saved-workflow-with-local-document-input`

- Who: Dispatch operator
- Given: Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.
- When: Run a saved workflow with a named local document input and a separate dispatch marker. Read the execution independently and parse the receiver's multipart body.
- Read back through: Signed Linux CLI and independent HTTP
- Then:
  - A CLI local document becomes the workflow multipart part while the separately supplied marker survives.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `cli-revoke-one-key-during-continuous-calls` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `cli-route-one-read-to-another-engine` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `cli-run-saved-workflow-with-local-document-input` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
