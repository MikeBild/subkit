# PROJ-13 design: set the signing secret of a trigger-created webhook

## Components

Reused
- `webhooks/inbound/service.ts`: `encryptSecret` with the row-bound AAD, `bindFromWorkflow` (its update path never touches the secret columns), `handleInbound`.
- `http/routes/hooks-inbound.ts`: `requirePermission`, `NotFoundError`, `BadRequestError`, `actorOf`.
- CLI `hooks create`: `readSource` (file or `-`).
- Cockpit: webhook card and sheet in `workflow-invocation.tsx`, `TextField`, `StatusBadge`.

New / changed
- Column `webhooks_inbound.secret_placeholder` (boolean, default `false`) and a backfill in the same migration.
- `webhooks/inbound/core/signing-secret.ts` (pure): when a hook reports a missing secret, when a value counts as empty, the guidance text.
- `setInboundSecret` replaces `rotateInboundSecret`: stores the secret, clears the marker and writes the audit entry in one transaction.
- `PUT /v1/webhooks/inbound/{id}/secret` with `{ secret }`, permission `inbound_hook:write`, answers the hook without the secret.
- `secret_missing` on every hook read: list, get, create, `GET /v1/workflows/{id}/invocation` (which also gains the hook `id`), MCP `list_inbound_hooks` / `get_inbound_hook`, CLI list and get.
- MCP and chat also get `secret_setup`, a sentence with the three ways to set the secret; the usage summary after saving a workflow carries it too.
- Audit action `webhook.inbound.secret_set`.
- CLI `subkit hooks set-secret <id> --secret-file <path|->`.
- Cockpit: state on the webhook card of the workflow page, field “Set signing secret” in its sheet (`webhook-secret.tsx`).

## Types and functions (pure core)

```ts
signingSecretMissing(hook: { secret_placeholder: boolean; native_verifier_config: unknown }): boolean
isEmptySigningSecret(secret: string): boolean
signingSecretSetup(hookId: string): string
```

`setInboundSecret(...) -> { status: "set"; row } | { status: "empty" } | { status: "not_found" }`

## Edges

- PostgreSQL through the existing `withTenantScope`; tests use the job's database.
- CLI tests replace `fetch`; Cockpit journeys use the route table of `journey-fixtures.tsx`.

## Inputs and triggers

- Placeholder creation: `bindFromWorkflow`, called by `workflows/trigger-bindings.ts:33` on activation. It is the only writer of `origin = 'trigger'` rows.
- Evidence for existing hooks: the audit entry `webhook.trigger.bound` with `kind: create` and `placeholder_secret: true`, written by the same function in the same transaction.

## Test plan

| Criterion | Test |
|---|---|
| AC-1 | `tests/journeys/webhook-signing-secret.journey.test.ts` (HTTP, MCP, invocation), CLI contract test, Cockpit journey |
| AC-2, AC-3, AC-4, AC-6, AC-7 | the same engine journey over HTTP with GitHub and Stripe signatures; CLI contract test; Cockpit journey |
| AC-5 | engine journey saves a new version with other `events` |
| AC-8 | `core/signing-secret.test.ts` and the undecryptable hint in `skip-and-verifier.test.ts` |
| Existing hooks | `db/migrations/inbound-secret-placeholder-migration.test.ts` |

## Decisions

- The marker is a column, not a comparison with a known value: the placeholder is random.
- A hook with `verify: none` keeps its marker but reports `secret_missing: false`; switching to a signed trigger later reports it correctly.
- Backfill marks a hook only with the creation entry and without a sign that a signed delivery was ever accepted (`webhook.trigger.fired`, a dedup entry, a held delivery). Otherwise no warning.
- Setting the secret is allowed for every hook, also those created through the API: the operation is the same and nothing in the spec excludes it.
- HTTP stores the value verbatim, as `POST /v1/webhooks/inbound` does; CLI and Cockpit trim surrounding whitespace, as `hooks create` does.
- The Cockpit section “Usage” also appears for people with `inbound_hook:read` but without `workflow:write`; otherwise they could neither see the state nor reach the field. The field itself needs `inbound_hook:write`.
- Rejected: an MCP tool for setting the secret (out of scope), telling the unauthenticated sender that the secret is missing (leaks configuration).
