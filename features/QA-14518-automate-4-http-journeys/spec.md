# QA-14518: Automate 4 http journeys

## Summary

Turn 4 specified http journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/http/<journey>.md`.

## User stories

- As a SubKit maintainer I want the http journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `finance-retains-decimal-cent-above-javascript-integer-range`

- Who: Finance workflow author
- Given: Managed Cloud Linux, signed v12.1.6 Engine, synthetic identities and isolated Compose resources.
- When: Add a one-cent bookkeeping adjustment to a decimal-string balance beyond the safe integer range and reopen the exact amount.
- Read back through: HTTP
- Then:
  - The adjustment adds exactly one cent to an integer-range decimal balance and keeps an ordinary cent adjustment exact.

### 2. `half-even-reconcile-mixed-statement`

- Who: Finance auditor and terminal operator
- Given: Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.
- When: Round five line items separately, compare two statements and read the stored approval decision.
- Read back through: Approved workflow and independent result readback
- Then:
  - Half-even rounding yields 24.44. The matching statement is approved; 24.43 stays open for review with a difference of 0.01.

### 3. `http-async-reconnect-retrieve-two-terminal-dispatch-results`

- Who: Asynchronous HTTP dispatch client
- Given: Signed local HTTP API with a bounded client and a synthetic transform. No writes to external systems.
- When: Store two 202 receipts, end the process, and in a new process poll by the stored IDs until completion.
- Read back through: Release HTTP API and separate client processes
- Then:
  - HTTP 202 returns distinct IDs. After reconnecting, the correct two completed results can be retrieved, and a replay does not create a third run.

### 4. `http-file-batch-mixed-slot-map`

- Who: Workspace member
- Given: Synthetic local workspace with two independent member identities.
- When: Exercise an upload lifecycle operation and read it back through an independent workspace identity.
- Read back through: HTTP
- Then:
  - apps/engine/src/api/files-schemas.ts:130-147; apps/engine/src/http/routes/files.ts:228-248. A mixed batch maps each input position to its existing file or a separate upload grant for new bytes.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `finance-retains-decimal-cent-above-javascript-integer-range` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `half-even-reconcile-mixed-statement` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `http-async-reconnect-retrieve-two-terminal-dispatch-results` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `http-file-batch-mixed-slot-map` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
