# PROJ-1: Distinguish non-write chat holds from external writes

## Summary

A chat hold describes what the user is being asked to do. A prompt asking whether browser authorization or credential setup is complete is an authorization hold, even if the separate browser flow saves a credential. It is not approval for the chat to perform an external write. A pending action that can write when approved remains a write hold, even though no write has happened yet.

## User stories

- As a workspace user, I want an authorization prompt to say that it asks me to finish signing in, so that I do not mistake it for approving a write.
- As an operator reading the audit log, I want each confirmation hold to record what it asked for, so that I can tell authorization prompts from write approvals.
- As a workspace user, I want every real external write to keep asking for my approval, so that no write runs without my consent.

## Acceptance criteria

- AC-1: When initial OAuth authorization, credential replacement through the browser link, or connector OAuth re-authorization opens a confirmation hold, the hold and its audit metadata report `confirmation_kind: "authorization"`, and the confirmation card shows it as an authorization request with the existing completion question and browser link. Proof: test apps/engine/src/conversations/tests/oauth-confirm-resume.test.ts; test apps/engine/src/conversations/tools/request-connector-reauth.test.ts; test apps/subkit/src/tests/elicit-router-authorization.test.tsx
- AC-2: Answering an authorization hold returns no `write_not_dispatched` result and dispatches no external write. Completing the browser flow resumes the conversation with the verified credential, while a response without a completed browser flow leaves the credential reported as not ready. Proof: test apps/engine/src/conversations/tests/oauth-confirm-resume.test.ts; test apps/engine/src/conversations/tests/auto-persist-write-not-dispatched.test.ts
- AC-3: When existing policy requires approval for an external MCP write, the tool returns no result before approval, and its card, pending hold and audit metadata report `confirmation_kind: "external_write"`. Proof: test apps/engine/src/conversations/tools/tests/external-mcp-protocol.test.ts
- AC-4: When a saved workflow preview holds write steps for approval, the user is asked before those steps run, and the card, pending hold and confirmation audit entry report `confirmation_kind: "external_write"` with `resolver_reason: "held_writes"`. A preview with no held write steps shows no held-write approval. Proof: test apps/engine/src/conversations/tests/confirm-gate-parity.test.ts; test apps/engine/src/conversations/tools/sdk-wrap/synthetic-workflow-tools.test.ts
- AC-5: A built-in external MCP resource or prompt retrieval that requires confirmation asks before running, and its card and audit metadata report `confirmation_kind: "generic"` instead of `external_write`. Proof: test apps/engine/src/conversations/tools/tests/external-mcp-protocol.test.ts
- AC-6: A remote MCP tool that claims to be read-only still shows an `external_write` approval card before it runs. Proof: test apps/engine/src/conversations/tools/tests/external-mcp-protocol.test.ts

## Edge cases

- The user declines an authorization hold or lets it expire: no write is approved and the credential stays not ready.
- The user answers an authorization hold without finishing the browser flow: the conversation reports the credential as not ready.
- A remote MCP server declares a tool read-only: the claim alone does not lift the write approval.
- A workflow preview without write steps: no held-write approval is shown.

## Out of scope

- Changing which actions require approval, what a user is authorized to do, or how the browser flow issues and validates authorization links.
- Rewriting historical audit records or changing non-hold re-authorization responses.
- Using live provider credentials in verification. Synthetic connectors, URLs and workflow fixtures are sufficient.

## Open questions

- None.
