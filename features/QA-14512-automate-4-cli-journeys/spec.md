# QA-14512: Automate 4 cli journeys

## Summary

Turn 4 specified cli journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cli/<journey>.md`.

## User stories

- As a SubKit maintainer I want the cli journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `integration-google-chat-retry-request-id-keeps-one-message`

- Who: Integration maintainer
- Given: Managed Cloud, signed Engine and CLI, isolated Compose, synthetic webhook receiver and contract-faithful Google Chat REST fixture.
- When: Run the same Chat workflow twice with one request ID, then reopen both step results and inspect the provider journal.
- Read back through: Signed CLI, HTTP execution and delivery readback, and local provider receivers
- Then:
  - Two product executions send the same Google Chat requestId and receive the original message resource, with exactly one message persisted.

### 2. `integration-google-chat-strict-reply-fails-without-new-thread`

- Who: Integration maintainer
- Given: Managed Cloud, signed Engine and CLI, isolated Compose, synthetic webhook receiver and contract-faithful Google Chat REST fixture.
- When: Run the strict reply against a missing thread, reopen the failed step, then send the same operation to an existing thread.
- Read back through: Signed CLI, HTTP execution and delivery readback, and local provider receivers
- Then:
  - A strict reply to a missing thread returns provider 404 NOT_FOUND, produces a failed Engine execution, and creates no message. A reply to a known thread succeeds.

### 3. `integration-outbound-delete-ends-delivery-keeps-sibling`

- Who: Subscription integration maintainer
- Given: Managed Cloud, signed Engine and CLI, isolated Compose storage and synthetic local HTTP receivers.
- When: Start an event that reaches both receivers, delete one subscription through the signed CLI, then produce two more events.
- Read back through: Signed Linux CLI, independent HTTP subscription and delivery readback, and two loopback receivers
- Then:
  - CLI deletes the selected active subscription. HTTP GET returns 404 not_found. New events reach only the sibling receiver.

### 4. `integration-outbound-overlap-signing-key-rotation`

- Who: Integration maintainer
- Given: Managed Cloud, signed Engine and CLI, synthetic loopback receivers and verified Compose teardown.
- When: Emit one event before, during and after overlapping signing keys and verify each envelope independently.
- Read back through: Signed Linux CLI and HTTP with independent loopback webhook receivers
- Then:
  - The receiver independently verifies just the current signing key, both keys during overlap, and just the promoted key afterward.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `integration-google-chat-retry-request-id-keeps-one-message` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `integration-google-chat-strict-reply-fails-without-new-thread` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `integration-outbound-delete-ends-delivery-keeps-sibling` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `integration-outbound-overlap-signing-key-rotation` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-5: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
