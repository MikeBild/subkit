# PROJ-1 design

Keep approval policy and credential verification unchanged; classify what the hold asks.

## Components and inputs
- `tools/authenticate-oauth.ts:483` and `tools/request-connector-reauth.ts:158,287` produce browser completion holds. Add `authorization` to `tools/ask-user/confirm-kinds.ts` and use it at these producers.
- `tools/sdk-wrap/external-mcp-tools.ts:471,510,600,615` produces audit metadata, card input and pause signals. Derive their shared kind from the resolved protocol operation: `call_tool` remains `external_write`; built-in resource/prompt operations use `generic`. Remote annotations do not decide this.
- `tools/sdk-wrap/synthetic-workflow-tools.ts:393` and `confirmation.ts:679` retain held-write classification and gating.
- `elicitations.ts` includes the confirmation input kind in the request audit metadata. `packages/shared/src/elicitation-constants.ts` accepts authorization while retaining legacy persisted OAuth cards. CLI `ConfirmPrompt` and `Router` recognize authorization; generated API schemas carry it to web clients. Existing card projection carries the input kind. Existing auto-persist only treats external_write and save_workflow_draft as write-shaped; authorization uses credential completion intents and existing readiness verification.

## Types and edges
Extend the existing confirmation kind union. Use one local discriminated-operation decision in the MCP adapter; no new dependencies or ports. Tests use disposable PostgreSQL, the existing fake MCP transport, and synthetic OAuth provider.

## Test plan
- AC-1: Assert authorization kind at all three browser completion producers and in projected pending prompts and audit metadata.
- AC-2: Exercise OAuth completion with and without a credential; authorization without an intent must not dispatch; decline remains non-writing.
- AC-3/AC-5: Exercise real MCP palette with a remote readOnlyHint tool and built-in reads; assert hold kind, audit kind and no premature remote execution.
- AC-4: Extend existing synthetic held-write gate test to assert pause and audit kinds; retain no-write preview coverage.
- AC-6: Run affected product tests plus factory checks on the final commit.

## Decisions
Do not infer safety from server annotations or change approval policy. Do not change auto-persist's write whitelist: the new kind is already excluded.

## Acceptance rework
1. Audit (AC-1, AC-3–6): expose validated confirmation kinds and held-write reasons in the existing audit read projection; exercise stored events through the HTTP endpoint and reject unrecognized/private values. Preserve all other audit allowlists.
2. Cards (AC-1, AC-3–6): carry the hold kind into both approval model producers, retain the OAuth completion question, and distinguish held-preview approval from a whole workflow run. Test rendered cards and inspect Storybook at both widths.
3. Boundary proofs (AC-2, AC-4): assert the saved workflow hold input and correlated projected audit, and verify positive browser-completion intents cannot dispatch or grant writes. Run all factory checks on the final commit.
