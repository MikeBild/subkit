# QA-7: Automate 4 http journeys

## Summary

Turn 4 specified http journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/http/<journey>.md`.

## Journeys

### 1. `api-caller-and-operator-agree-on-fractional-timezone-budget-reset`

- Who: Public API caller and product operator
- Given: Managed Cloud, signed Linux Engine, synthetic OIDC caller, operator view, independent provider and host IANA calendar calculation. No system clock changes.
- When: Set Pacific/Marquesas, start a synthetic billable call while its calendar date differs from UTC, and reopen both budget views against independently calculated local midnight.
- Read back through: Public caller budget and operator app HTTP, independent provider and host IANA time zone calculation
- Then:
  - Caller budget and operator app view use the configured IANA date and matching fractional-offset midnight rather than the Engine UTC date. A real billed call updates the expected local day.

### 2. `api-caller-can-distinguish-budget-refund-before-dispatch-from-charge-after-dispatch`

- Who: Public API caller with a configured daily budget
- Given: Managed Cloud, signed v12.1.6 Engine, synthetic OIDC users, disposable PostgreSQL and S3-compatible store, independent HTTP provider.
- When: Use one failing workflow with a failure before dispatch and a second failure after a successful independent provider receipt. Reopen usage and history and exercise the quota with a fresh unit and a separate caller.
- Read back through: Public executions and budget HTTP API, independent synthetic HTTP provider
- Then:
  - A failure before billable dispatch refunds the unit. A failure after a billable request is sent retains the charge. A fresh unit at quota receives 429 rate_limited without causing a second dispatch.

### 3. `api-caller-gets-byte-limit-refusal-before-budget-or-dispatch`

- Who: Public API caller with a configured input byte guard
- Given: Managed Cloud, signed Linux Engine, synthetic OIDC users and independent HTTP provider.
- When: Submit multibyte UTF-8 strings and serialized JSON objects at 40 and 41 bytes. Reopen caller budget and execution history, and compare with the independent provider receipts.
- Read back through: Public budget and executions HTTP API, independent synthetic HTTP provider
- Then:
  - A 40-byte UTF-8 string and a 40-byte serialized JSON object are accepted. Their 41-byte variants return HTTP 400 invalid without consuming a unit, creating an execution or dispatching a request.

### 4. `api-caller-gets-retry-after-for-daily-budget-refusal`

- Who: Public API caller with a configured daily budget
- Given: A disposable SubKit installation built from the subject under test
- When: Read the Retry-After header for an exhausted daily caller budget
- Read back through: HTTP
- Then:
  - Read the Retry-After header for an exhausted daily caller budget

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `api-caller-and-operator-agree-on-fractional-timezone-budget-reset` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `api-caller-can-distinguish-budget-refund-before-dispatch-from-charge-after-dispatch` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `api-caller-gets-byte-limit-refusal-before-budget-or-dispatch` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `api-caller-gets-retry-after-for-daily-budget-refusal` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.
