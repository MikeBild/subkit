# PROJ-1: Distinguish non-write chat holds from external writes

## Summary

A chat hold describes what the user is being asked to do. A prompt asking whether browser authorization or credential setup is complete is an authorization hold, even if the separate browser flow saves a credential. It is not approval for the chat to perform an external write. A pending action that can write when approved remains a write hold, even though no write has happened yet.

## Acceptance criteria

- AC-1: When initial OAuth authorization, secure browser credential replacement, or connector OAuth re-authorization opens a confirmation hold, its kind is `authorization`. The corresponding audit metadata reports `confirmation_kind: "authorization"`. Where a confirmation card is shown, it identifies the request as authorization, not as `external_write` or approval to perform a write. The existing completion question and secure browser link remain available on the surfaces that already show them.
- AC-2: Answering an authorization hold does not dispatch an external write, grant approval for one, or produce a `write_not_dispatched` result. Completing the browser flow still allows the existing credential verification and resume behavior. A response without a completed browser flow does not establish that the credential is ready, and declining or allowing the hold to expire does not approve any write.
- AC-3: When existing policy requires approval for an external MCP write, the tool does not run before approval. Its card and pending hold still identify it as `external_write`, and the corresponding audit metadata records `confirmation_kind: "external_write"`.
- AC-4: When a saved workflow preview holds write steps for approval, the user is still asked before those steps run. Its card and pending hold retain `external_write`, and its confirmation audit entry retains `confirmation_kind: "external_write"` and `resolver_reason: "held_writes"`. A preview with no held write steps does not open a held-write approval.
- AC-5: A plain confirmation question or an approval prompt for an operation SubKit knows is read-only uses `generic` rather than `external_write`. For example, a built-in external MCP resource or prompt retrieval that requires confirmation still asks before running, but its card and audit metadata do not classify it as a write. A remote server's unverified read-only claim alone does not establish that its tool cannot write or change its approval requirements.
- AC-6: Passing unit tests assert the kind for initial OAuth authorization, both connector re-authorization holds, external MCP confirmations for a write and a known read-only operation, the synthetic workflow held-write prompt, and the corresponding held-write audit record. Tests also cover non-write handling when an authorization hold is answered and continued approval gating for real writes.

## Out of scope

- Changing which actions require approval, what a user is authorized to do, or how the secure browser flow issues and validates authorization links.
- Rewriting historical audit records or changing non-hold re-authorization responses.
- Using live provider credentials in verification. Synthetic connectors, URLs and workflow fixtures are sufficient.

## Open questions

- None.
