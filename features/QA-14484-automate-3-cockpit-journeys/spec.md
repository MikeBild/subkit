# QA-14484: Automate 3 cockpit journeys

## Summary

Turn 3 specified cockpit journeys into automated journeys that the nightly runner executes. Each journey already has its acceptance criteria in `qa/journeys/cockpit/<journey>.md`.

## User stories

- As a SubKit maintainer I want the cockpit journeys below to run every night, so that a regression on that surface opens a found-by-qa issue with evidence.

## Journeys

### 1. `app-operator-inspects-separate-deployments`

- Who: Workspace administrator
- Given: A signed Linux release, synthetic app callers, two parallel deployments and a dedicated receiver. Independent HTTP, ledger and receiver evidence.
- When: Open the production app and the preview app separately with the signed CLI and read identities, workflow, readiness and usage against HTTP and the ledger.
- Read back through: Cockpit and an independent HTTP read-back
- Then:
  - For each app, the caller and the workflow match the HTTP data. Readiness and usage are attributed to the correct deployment.

### 2. `app-operator-restores-target-deployment-with-preview-continuity`

- Who: Workspace administrator
- Given: A signed Linux release, synthetic app callers, two parallel deployments and a dedicated receiver. Independent HTTP, ledger and receiver evidence.
- When: Revoke the current production approval, remove the production configuration specifically, restore the original definition from the CLI history and approve it again. Check the preview separately.
- Read back through: Cockpit and an independent HTTP read-back
- Then:
  - Only the target caller temporarily loses access. After the renewed approval the same caller returns the baseline result. The preview keeps working on its previous version.

### 3. `approval-delegate-existing-choice-gains-eligibility-after-role-change`

- Who: Member and administrator
- Given: An isolated workspace and a real approval. Push delivery and delivery time are not verified.
- When: Save a delegate who is not eligible, have an administrator make that person a member, and read the same open approval again.
- Read back through: Cockpit and an independent HTTP read-back
- Then:
  - The approval first stays with the requester and, after the role change, names the saved delegate without the delegate being saved again.

## Rules

- Add or extend a harness under `qa/` and register it in `qa/journeys/catalog.json`: set the journey's `status` to `automated`, its `suite` to the suite name and list the id in that suite's `cases`.
- A suite follows the journey contract in `qa/runner/README.md`: it starts SubKit from `qa/coverage/release-pin.json`, isolates its Compose project, writes a receipt with one verdict per journey and tears everything down.
- Expected behaviour comes from the criteria above and the SubKit documentation, never from the current implementation.
- When SubKit violates a criterion, keep the journey, set `status` to `known-failing` and describe the defect in `reason`. Never weaken a criterion to make a journey pass.
- Regenerate `qa/journeys/**/*.md` with `bun qa/runner/cli.ts specs` and keep `bun test qa/runner` green.
- Write every new or changed journey text in English.
- Do not change product code under `apps/`, `packages/` or `scripts/`.

## Acceptance criteria

- AC-1: `app-operator-inspects-separate-deployments` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-2: `app-operator-restores-target-deployment-with-preview-continuity` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-3: `approval-delegate-existing-choice-gains-eligibility-after-role-change` runs in a suite listed in `qa/journeys/catalog.json`, reads its effect back through an independent channel and reports `passed` on the current `main`, or `failed` with the observed behaviour when SubKit violates a criterion above.
- AC-4: `bun qa/runner/cli.ts run --target main --only <id>` runs each journey locally and writes its verdict.

## Edge cases

- When the environment cannot run a suite, the suite exits 77 and the runner reports the journey as `blocked`, not as `failed`.

## Out of scope

- Product fixes for the defects a journey finds; they follow as separate issues labelled `found-by-qa`.

## Open questions

- None.
