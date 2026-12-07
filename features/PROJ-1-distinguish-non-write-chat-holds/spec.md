# PROJ-1: Distinguish non-write chat holds from external writes

## Summary

A chat hold describes what the user is being asked to do. A prompt asking whether browser authorization or credential setup is complete is an authorization hold, even if the separate browser flow saves a credential. It is not approval for the chat to perform an external write. A pending action that can write when approved remains a write hold, even though no write has happened yet.

## User stories

- As a chat user I want browser sign-in questions to be labeled as authorization, so that I can distinguish completing sign-in from approving a write.
- As a workspace member I want write approvals to remain gated, so that answering a non-write question does not authorize an external change.

## Acceptance criteria

- AC-1: When initial OAuth authorization, browser credential replacement, or connector OAuth re-authorization opens a confirmation hold, its kind is `authorization`. The corresponding audit metadata reports `confirmation_kind: "authorization"`. Where a confirmation card is shown, it identifies the request as authorization, not as `external_write` or approval to perform a write. The existing completion question and browser authorization link remain available on the surfaces that already show them. Proof: test apps/engine/src/conversations/tests/oauth-confirm-resume.test.ts; test apps/engine/src/conversations/tools/request-connector-reauth.test.ts; test apps/subkit/src/tests/elicit-router-authorization.test.tsx; story apps/cockpit/src/features/chat/ui/approval-card.stories.tsx#Authorization
- AC-2: Answering an authorization hold does not dispatch an external write, grant approval for one, or produce a `write_not_dispatched` result. Completing the browser flow still allows the existing credential verification and resume behavior. A response without a completed browser flow does not establish that the credential is ready, and declining or allowing the hold to expire does not approve any write. Proof: test apps/engine/src/conversations/tests/oauth-confirm-resume.test.ts; test apps/engine/src/conversations/tests/auto-persist-write-not-dispatched.test.ts
- AC-3: When existing policy requires approval for an external MCP write, the tool does not run before approval. Its card and pending hold still identify it as `external_write`, and the corresponding audit metadata records `confirmation_kind: "external_write"`. Proof: test apps/engine/src/conversations/tools/tests/external-mcp-protocol.test.ts
- AC-4: When a saved workflow preview holds write steps for approval, the user is still asked before those steps run. Its card and pending hold retain `external_write`, and its confirmation audit entry retains `confirmation_kind: "external_write"` and `resolver_reason: "held_writes"`. A preview with no held write steps does not open a held-write approval. Proof: test apps/engine/src/conversations/tests/confirm-gate-parity.test.ts; test apps/engine/src/conversations/tools/sdk-wrap/synthetic-workflow-tools.test.ts
- AC-5: A plain confirmation question or an approval prompt for an operation SubKit knows is read-only uses `generic` rather than `external_write`. For example, a built-in external MCP resource or prompt retrieval that requires confirmation still asks before running, but its card and audit metadata do not classify it as a write. A remote server's unverified read-only claim alone does not establish that its tool cannot write or change its approval requirements. Proof: test apps/engine/src/conversations/tools/tests/external-mcp-protocol.test.ts
- AC-6: The unit test command exits 0 and asserts the kind for initial OAuth authorization, both connector re-authorization holds, external MCP confirmations for a write and a known read-only operation, the synthetic workflow held-write prompt, and the corresponding held-write audit record. Tests also cover non-write handling when an authorization hold is answered and continued approval gating for real writes. Proof: test apps/engine/src/conversations/tests/oauth-confirm-resume.test.ts; test apps/engine/src/conversations/tools/request-connector-reauth.test.ts; test apps/engine/src/conversations/tools/tests/external-mcp-protocol.test.ts; test apps/engine/src/conversations/tests/confirm-gate-parity.test.ts; test apps/engine/src/conversations/tools/sdk-wrap/synthetic-workflow-tools.test.ts; test apps/engine/src/conversations/tests/auto-persist-write-not-dispatched.test.ts

## Edge cases

- Confirming before the browser flow completes does not establish credential readiness. Declined or expired authorization holds do not approve writes.
- A workflow preview with no held write steps opens no held-write approval.
- A remote server's unverified read-only annotation does not change write approval requirements.

## Out of scope

- Changing which actions require approval, what a user is authorized to do, or how the secure browser flow issues and validates authorization links.
- Rewriting historical audit records or changing non-hold re-authorization responses.
- Using live provider credentials in verification. Synthetic connectors, URLs and workflow fixtures are sufficient.

## Open questions

- None.
