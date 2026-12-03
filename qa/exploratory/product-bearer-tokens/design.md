# QA-5: token-verification journeys (product bearer tokens, part 1)

Spec: `features/QA-5-new-journeys-product-bearer-tokens/spec.md`, narrowed by the owner's answer on
issue #18 (2026-11-27): this part delivers the shared OIDC issuer, the shared launcher helper and
3 token-verification journeys. Caller limits go to QA-7, the per-user daily quota to QA-8.

Source chapter at the pinned commit (read from `qa/coverage/release-pin.json`, never hard-coded in a harness):
`apps/engine/src/http/reference/product-bearer-tokens-and-caller-budgets.en.md`, sections
"Configure provider and product" (lines 14 to 52) and "How SubKit verifies the token" (lines 54 to 65).

## Journeys

| id | persona | goal | action | expected (quoted) | kind | why not a duplicate |
| --- | --- | --- | --- | --- | --- | --- |
| J1 `app-user-runs-product-workflow-with-own-sign-in` | Signed-in app end user | Start the app's assistant workflow with the app's own sign-in, without a SubKit key | `POST /v1/executions` with only `{workflow_id, idempotency_key, async, input}` and `Authorization: Bearer <ES256 token>` of the local issuer; admin reader lists users with its own key | "How SubKit verifies the token": "SubKit claims a token only when it is a compact JWS ... and its `iss` equals a configured `issuer_url`." "What a product caller may do": "On a subject's first verified token, SubKit creates a product user. It gets the built-in member role" | success | The catalog's product entries (`product-customer-save-reopen-own-delivery-preference`, the `api-caller-*` budget cases) take a verified token for granted and assert a business effect or a quota. None asserts the first-token provisioning (one new member user) of the chapter's own provider configuration (`required_claims` with a dot path, `reject_anonymous`, `clock_tolerance_s`). |
| J2 `app-token-failing-a-verification-rule-is-refused` | App operator configuring SubKit | A forged, stale or foreign token never runs the product workflow | Same request with six tokens, each failing exactly one rule (key not in JWKS, wrong `aud`, `exp` beyond tolerance, non-UUID `sub`, `claims.tier` not `member`, `is_anonymous: true`), then a valid control token; admin reader lists users | "If any check fails, SubKit answers `401 {"code":"unauthorized","error":"unauthorized","message":"invalid bearer token"}`." | justified rejection | No catalog entry sends an invalid product token. One journey, not six: the goal and action are the same (one refusal promise); the six tokens are its data set (`docs/quality-criteria.md`, Admission). |
| J3 `app-user-signs-in-again-after-expired-token` | Signed-in app end user | Keep using the app after the sign-in went stale, without a lock-out or a second account | Token of one subject expired 120 s ago (tolerance 30 s), then expired 10 s ago, then a fresh sign-in of the same subject; admin reader lists users | "SubKit then verifies: ... `exp`, `iat` and a `sub` in UUID format" with `"clock_tolerance_s": 30`; the 401 body above; "On a subject's first verified token, SubKit creates a product user." | recovery after a failure | Different goal from J2 (continuity of one user across a refused and a renewed token, one account per subject, tolerance window), different action (same subject, three tokens in time order). No catalog entry covers token expiry or re-sign-in. |

Expected values are fixed above before the first run. A deviation is a truthful `failed` with its
first deviating row; it is never loosened.

## Evidence (AC-3)

- Action on the product surface: Engine HTTP with the app's bearer token only.
- Independent reads: (1) the Engine log, checked by `qa/lib/verify-log.py`: every claimed call with
  its status inside the run window, the claimed executions present and **no other execution** (a
  refused token that started a run fails the attempt); (2) the user list read with a separate
  workspace-admin API key (product users created, their role). The app's own readback of its
  execution is recorded but is not the verdict.
- An admin key gets 404 for a product caller's execution on v13.2.0, so executions are confirmed
  through the Engine log rather than an admin execution readback.

## Shared parts (AC-0)

- `qa/lib/oidc-issuer.mjs`: ES256 issuer on 127.0.0.1 (discovery document and JWKS), key pair per
  run, `mint(claims, {iat, exp, key})`, `rotate()`. Tested by `qa/lib/oidc-issuer.test.mjs`.
  It runs inside the journey process the launcher starts, so a journey signs tokens with chosen claims.
- `qa/lib/launcher.sh`: the body of `qa/lib/launcher-template.sh` as functions
  (`qa_launcher_begin`, `qa_launcher_assert_release`, `qa_launcher_start_engine`, cleanup trap).
  The thin `local.sh` (13 lines) still resolves `QA_PIN_TAG`, asserts `"$QA_PIN_COMMIT"` and calls
  `verify-log.py` itself, the shape `qa/cloud/bulk_retest.py` `launcher_units()` accepts.

## Bulk retest and admission

A new journey is in no catalog file yet, and the factory never adds it there (AC-6). The nightly
bulk retest (`.github/workflows/bulk-retest-linux.yml`) takes it up as follows:

1. `launcher_units()` gives each launcher folder the unit `launcher-<folder>` with the reviewed ids
   its sources name plus the id its `journey.mjs` declares as `export const ID = '<id>'`.
2. `new_launcher_rows()` queues each declared id that is neither admitted, pending nor carried
   (kind `new`, priority 4, the same as a pending retest); `plan` chooses and shards the unit, and
   `auto_admit.py reserve` reserves the id.
3. The workflow runs `local.sh <results> <reservation>`; `result.json` has one attempt with persona,
   goal, action, expected, outcome_readback and source_proof.
4. `bulk_retest.py build` takes the definition from the reviewed file when there is one, otherwise
   from that Engine-log-verified result row (`launcher_definition()`; a missing field or a
   source_proof without a URL makes it not admissible). The admission row has no `retest_of`.
5. `auto_admit.py admit` admits a `passed` journey (or a `failed` one with a filed issue) into
   `qa_owned_reviewed_cases`; anything else is released. From then on it is a normal retest case.

Tested in `qa/cloud/test_bulk_retest.py` (`test_new_launcher_journey_*`, part of the `journey-lib`
check), and once with a real J1 run on v13.2.0: plan, reserve, run, build and a dry-run admission
admitted J1.
- `qa/lib/product-journey.mjs`: owner session, admin reader, product workflow with a live
  authority, the chapter's provider and product configuration, the app's run request, `finish()`.
- `qa/lib/verify-log.py`: the QA-1 Engine-log check, shared.

## Mutation check (AC-4)

Each journey's verdict is a pure `decide(observed, expectation)`. `test_mutation.py` feeds the
observations of a real run (`fixtures/<id>.json`) with the own and the flipped expectation
(J1 accepted → refused, J2 refused → accepted, J3 recovers → stuck) and asserts `passed` and
`failed`. `QA_FLIP_EXPECTATION=1` flips the expectation inside a live launcher run.

# QA-7: caller-limit journeys (product bearer tokens, part 2)

Spec: `features/QA-7-new-journeys-product-caller-limits/spec.md`. Same chapter at the pinned commit,
section "What a product caller may do" (lines 67 to 77). Shared issuer, launcher helper and
Engine-log check from QA-5; database from `QA_EXTERNAL_DATABASE_URL`. Rows fixed before any code.
Row ids J4 to J7 belong to this section; the QA-8 section below numbers its rows on its own (J7 to J9),
so a row is named with its section (for example QA-7 J7).

Two promises of the section already have a reviewed catalog entry and are therefore **not** built
again (AC-2): the ignored `x-subkit-environment` header
(`product-caller-retains-bound-environment-against-client-override`) and a caller reading only its
own executions (`product-caller-reopen-own-execution-without-peer-access`).

| id | persona | goal | action | expected (quoted) | kind | why not a duplicate |
| --- | --- | --- | --- | --- | --- | --- |
| J4 `app-user-is-refused-the-mcp-surface` | Signed-in app end user | An app user's sign-in never opens SubKit's MCP surface, while the product workflow still runs for them | With a verified token of the chapter's provider: `POST /mcp` (JSON-RPC `initialize`, then `tools/list`), then the app's normal `POST /v1/executions` as control | "What a product caller may do": "No MCP surface: `/mcp` answers `403 product_caller_forbidden`" | justified rejection | The 439 catalog mentions of `/mcp` all use SubKit keys or MCP tokens; none sends a product caller's token, and no entry expects `product_caller_forbidden`. |
| J5 `app-user-account-stays-limited-to-its-product` | App operator configuring SubKit | The per-user account SubKit creates can only run the product's own saved workflow: no other product's workflow, no new workflow, no API key | With one verified token: run a saved workflow whose `product_id` is another product, create a workflow draft, create an API key, then run the product's own workflow; the admin reader lists API keys with its own key | "The product ceiling leaves this principal ... only `workflow:run`, `execution:read` and `execution:abort`. These apply to saved workflows with the same `product_id`" and "`oidc_bearer` providers never issue API keys or browser sessions". Refusal = 403 or 404 without an execution, draft or key. | justified rejection | Different goal from J4 (the HTTP permission ceiling, not MCP) and from the catalog's peer-execution entry (reading another caller's run, not starting or minting). One journey: the three forbidden requests are its data set. |
| J6 `app-user-with-a-workspace-email-gets-a-separate-member-account` | Signed-in app end user | Signing in to the app with the same email as a workspace admin gives the app user their own limited account, never the admin's | Token whose `email` claim (`email_verified: true`) is the admin reader's address runs the product workflow; the token then tries `GET /v1/identity/users`; the admin reader lists users and reads its own role with its own key | "It gets the built-in member role, a placeholder address and an identity binding to the provider, issuer and product; email addresses are never linked." | success | QA-5 J1 asserts first-token provisioning only; no entry sends a token whose email collides with an existing workspace user. Effect: a new member with a placeholder address, the admin unchanged, the token refused admin reads. |
| J7 `app-retries-live-after-held-preparation-is-refused` | Signed-in app end user | The app recovers when it asked for a held preview: the preview is refused, the same request without `hold_writes` runs live | `POST /v1/executions` with `hold_writes: true`, then the same request (new idempotency key) without it | "The run then does not start as a held preparation ... `hold_writes: true` answers `403 product_preparation_forbidden`." "Runs of a product principal verified through `oidc_bearer` are always live." | recovery after a failure | No catalog entry contains `hold_writes` or `product_preparation_forbidden`. Effect: no execution for the refused request (Engine log), one live execution (`hold_writes: false`) for the retry. |

Evidence (AC-3) as for QA-5: the Engine log (`verify-log.py`: every claimed call with its status,
exactly the claimed executions, so a refused request that still started a run fails the attempt)
plus the admin reader's own-key readbacks (users, roles, API keys). Mutation check: J4 and J5
refused → accepted, J6 separate → linked, J7 recovers → stuck (`test_mutation.py`).

Observed on v13.2.0 (first runs, recorded in the QA-7 report): `/mcp` answers 403 with
`code: "forbidden"` and `message: "product_caller_forbidden"`. The chapter's "`403 <identifier>`"
names the refusal code (`hold_writes: true` answers `code: "product_preparation_forbidden"`, as J7
observes), so J4 keeps its expectation: every MCP call must carry `code: "product_caller_forbidden"`.
J7 applies the same reading: the held request must carry `code: "product_preparation_forbidden"`;
the identifier only in `message` fails on the row `held: code`. Both journeys decide on fixed rows
in order and record the first deviating row.
On v13.2.0 J4 is a truthful `failed`; its `result.json` records the first deviating row
(`initialize: code`, expected `product_caller_forbidden`, actual `forbidden`). `test_mutation.py`
proves the expectation on the documented answer (the recording with only that value corrected) and
asserts the recorded failure with exactly that row.

# QA-8: per-user daily quota journeys (product bearer tokens, part 3)

Spec: `features/QA-8-new-journeys-per-user-daily-quota/spec.md`. Same chapter at the pinned commit,
sections "Daily quota per caller" (lines 79 to 93), "Charge and refund" (lines 95 to 104) and
"Endpoints for product clients" (lines 106 to 112). Written before any QA-8 code.

Fixture (all three): the product's assistant workflow from the shared helper, extended by
`execution_guards.caller_daily_limit {bucket: "assistant", limit: 1, tz: "Europe/Berlin", unit: "unit",
lease_ms: 60000, billable_steps: ["receipt"], max_metered: 5, commit_when: "true", attach_usage_as: "usage"}` on a workflow with `execution_privacy: "sensitive"` ("A sensitive product workflow"), and the
chapter's `oidc_bearer` provider of QA-5. Each signed-in app user is a distinct `sub` of the local
issuer; the app sends only `{workflow_id, idempotency_key, async, input}` with the user's token.

| id | persona | goal | action | expected (quoted) | kind | why not a duplicate |
| --- | --- | --- | --- | --- | --- | --- |
| J7 `app-user-reads-own-daily-allowance-and-reset` | Signed-in app end user | See in the app how much of today's allowance is left and when it renews, before and after asking | The app reads `GET /v1/budget` with the user's token, runs the assistant once, reads `GET /v1/budget` again; a second signed-in user of the same app reads its own budget | "Endpoints for product clients": "`GET /v1/budget` returns `{usedToday, dailyLimit, day, resetsAt}` for the product's assistant workflow." "Charge and refund": "On success SubKit commits the unit if `commit_when` is true." "A successful run's sensitive result contains `usage: {usedToday, dailyLimit}`." Reset: "It then reserves one unit per caller and local day" with `tz` | success | The catalog's budget entries (`api-caller-*`, `operator-caller-budget-*`, `mcp-app-budget-day-follows-assistant-timezone`) read the budget as an API-key caller, an operator in Cockpit or MCP. None reads it as the product client with the app's own bearer token, where `/v1/budget` resolves the product's assistant workflow from the token, nor checks that the count is per signed-in user (a second subject still sees 0). |
| J8 `app-user-over-daily-quota-keeps-paid-answer-and-is-refused` | Signed-in app end user | After the day's allowance is used, a lost response can still be fetched again, a new question is refused with the usage, and another user is not affected | User A asks once (unit u1); the app repeats the same request with the same `idempotency_key` (lost response); A asks a new question (unit u2); user B asks (unit u1); A reads `GET /v1/budget` | "Daily quota per caller": "It then reserves one unit per caller and local day, in the same transaction that creates the execution, and only after the idempotency replay check. A replay therefore never charges." "`429 {"error":"rate-limited","code":"rate_limited","message":"…","usage":{"usedToday":50,"dailyLimit":50}}` when the day is used up" and "Refusals create no execution" | justified rejection | `operator-caller-budget-replay-preserves-billing-ledger` replays below the limit and compares the ledger; `operator-caller-budget-hold-and-recover` raises the limit. Here the replay happens **at** the limit (it must not be refused, since the replay check comes before the reservation), the refusal must carry the documented `usage` body, and the other caller is a second end user of the same product token provider. |
| J9 `app-user-gets-unit-refunded-after-failed-run-and-asks-again` | Signed-in app end user | When the assistant fails before anything billable succeeded, the user keeps the allowance and can ask again the same day | User A asks with an input that makes the workflow fail; the app reads the failed run (`GET /v1/executions/{id}`) and `GET /v1/budget`; A asks the same unit again with a new `idempotency_key` and reads the budget | "Charge and refund": "A failed, aborted or timed-out run gets the unit refunded only under three conditions: no billable request was sent, no billable step succeeded, and no other run of the unit is active." "`GET /v1/executions/{id}` also returns `execution_id` and `error: {code}` for failed or timed-out runs." | recovery after a failure | `api-caller-can-distinguish-budget-refund-before-dispatch-from-charge-after-dispatch` checks refund vs. charge for an API-key caller with a provider receipt and never asks again with the refunded unit. Here the product user recovers: the refunded unit is used by a successful retry the same day (limit 1), proving the refund is real, and the app reads the documented `error: {code}`. |

Expected values are fixed above before the first run; a deviation is a truthful `failed` with its
first deviating row.

Evidence (AC-3): the Engine log through `qa/lib/verify-log.py` (every claimed call and execution
and no other execution: a refused call that started a run fails), plus the budget read back on the
separate `GET /v1/budget` read and, for J7 and J8, by a second user's token. The run's "sensitive
result" with its `usage` is read separately with `GET /v1/executions/{id}/result` (it is attached
when the run settles, so the response of the `POST` itself does not carry it). The response of the
charging call is recorded but never the verdict alone.

Shared additions in `qa/lib/product-journey.mjs` (QA-5 calls unchanged): `publishProductWorkflow`
takes a definition extension, `runAsApp` takes a chosen `input` and `idempotencyKey`, `budget()`
and `result()` are the app's reads, `DAILY_QUOTA`, `quotaWorkflow`, `isBudget` (today's local day,
next local midnight of `tz` as `resetsAt`) and `usageOf` are the quota fixture and its pure checks.

Mutation check (AC-4): J7 counted → `not_counted`, J8 refused → `charged_again` (the replay or the
over-quota call is admitted as a new charge), J9 recovers → `kept_charge`.
