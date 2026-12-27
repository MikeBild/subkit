# PROJ-8 design: read approval rules everywhere, propose changes for browser confirmation

## Components

Reused
- `identity/persistence/external-approval-policy.ts`: `readExternalPolicy`, `externalPolicyView`, `governingRule` (via `identity/core/approval-rule-match.ts`).
- `identity/persistence/approval-classes.ts`: `readApprovalClasses`, `changeApprovalClasses`.
- `api/operations/external-approvals.ts`, `api/operations/approval-classes.ts`: the existing `GET`/`PUT` operations and their validation.
- `tools/approval.ts` (`requestApproval`, `grantApproval`, `declineApproval`, `APPROVAL_TTL_MS`) and the approval page `http/routes/tool-approval-ui.ts`.
- Static MCP tool registry `tools/providers/static.ts`; CLI `apps/subkit/src/commands/settings.ts` and engine client `apps/subkit/src/engine-client/settings.ts`.

New / changed
- `identity/core/effective-approval.ts` (pure): which row decides a target and at which level.
- `api/operations/workspace-approvals-access.ts`: one access decision for reading and proposing (administrator of the active workspace, any credential) and one for applying (administrator in a browser session).
- `GET /v1/workspace/approval-rules` and `GET /v1/workspace/approval-classes` read for administrators on every credential (API key, MCP OAuth token, browser session). `PUT` keeps the browser-session requirement for direct changes.
- `GET /v1/workspace/approval-rules/effective?connector_id=&operation=`: the effective rule for one target.
- MCP tool `subkit_approval_rules` (admin mode, read): rules, classes and, with `connector_id`, the effective rule. It calls the same operation handlers as HTTP.
- CLI `subkit settings approvals [rules|classes|effective]`: calls the HTTP routes.
- Proposals: `PUT` without a browser session, MCP `subkit_propose_approval_change` and CLI `subkit settings approvals propose rules|classes` validate like `PUT` and store a tool approval of the pseudo tool `workspace_approval_change` (`api/operations/approval-proposals.ts`). The change, its per-row labels, the proposing actor and the surface travel in the encrypted approval preview.
- Approval page (`http/routes/tool-approvals.ts`, `tool-approval-ui.ts`): renders old mode → new mode per row; on approve it checks the approver is a workspace administrator and applies the change through `applyApprovalProposal` (`api/operations/approval-proposal-apply.ts`) before granting; a stale base answers `409`, an invalid target `422`, both with a link back to the rules.

## Types and functions (pure core)

```ts
type RuleLevel = "action" | "connector" | "driver" | "workspace";
type EffectiveDecision =
  | { decided_by: "rule"; mode: "ask" | "allow"; level: RuleLevel; rule: ApprovalRule }
  | { decided_by: "default" | "not_adopted"; mode: "ask" | "allow"; level: null; rule: null };
type RuleParticipation = "governed" | "not_adopted";
effectiveApproval(rules, target: { area; connector_id; operation }, write: boolean, participation: RuleParticipation)
  -> { operational: EffectiveDecision; egress: EffectiveDecision }
ruleLevel(rule: ApprovalRuleTarget): RuleLevel
```
Defaults mirror `resolveExternalPolicy`: Egress asks without a rule; a direct write asks without a rule; a read is allowed. Participation comes from `connectorParticipation(policy, connector)` in `external-approval-policy.ts`, the same answer `describeExternalCall` uses: a connector created before the first save and not adopted is `not_adopted`, its operational class follows the default whatever its rows say; Egress rows reach every connector.

Access (`workspace-approvals-access.ts`):
```ts
readingAdministrator(principal, tenant_id): ResolvedPrincipal | Rejection   // 401 / 403 forbidden
applyingAdministrator(principal, tenant_id): ResolvedPrincipal | Rejection  // + 403 human_confirmation_required
```

## Edges
- HTTP: `defineOperation` routes, tested through the HTTP test server (`http/tests/setup.ts`) with API keys and `browserSessionHeaders`.
- MCP: static tool entry that builds an `OperationScope` from the MCP principal and calls the operation handler; tested with `startMcpTestSuite`.
- CLI: engine-client methods on the generated OpenAPI types; the parity test drives the same client methods against the HTTP test server.

## Inputs and triggers
- Rules and revision: `externalApprovalPolicies` via `readExternalPolicy` (`identity/persistence/external-approval-policy.ts:64`).
- Classes: `tenants.approval_classes` via `readApprovalClasses` (`identity/persistence/approval-classes.ts`).
- Levels: identical to `resolveExternalPolicy` scope (`external-approval-policy.ts:121-131`), so the read answer matches what `call_connector` decides.
- Area of a target: connector driver from `externalPolicyView().catalog`.

## Test plan
- `identity/core/effective-approval.test.ts` — AC-2: action, connector, driver, workspace and default levels for the operational class and Egress.
- `http/routes/workspace-approvals-read.test.ts` — AC-1: browser session (Cockpit), API key and the MCP tool return the same rules, revision and classes; AC-2: the effective route answers the same as the MCP tool; AC-8: a member gets `403 forbidden` on HTTP and MCP; unknown connector answers `422` on both.
- CLI client test — AC-1: `approvalRules()`, `approvalClasses()`, `effectiveApproval()` against the test server equal the HTTP answer.
- `mcp/tests/approval-rules-propose.mcp.test.ts` — AC-3, AC-6, AC-7, AC-8 (proposing); `mcp/tests/approval-rules-approve.mcp.test.ts` — AC-4, AC-5, AC-6 and the edge cases (decline, member approver, two proposals, deleted connector). Originally planned as: AC-3..AC-7 in a proposal test (proposal stored, nothing applied, `409 approval_required`; approval applies with the audit entry plus `proposal_id`, `proposed_by`, `surface`; stale revision `409`; invalid input `422` before storing).

## Decisions
- Read access widened on the existing `GET` routes instead of new read routes: the Cockpit and every other surface share one contract (AC-1 parity).
- Proposals reuse `tool_approvals` instead of a new table: same lifetime, same approval page, same audit trail (spec decision).
- Approval classes have no revision column; a classes proposal carries the classes it was made against and approval answers `409` when they differ (AC-6).
- Rejected: an MCP write tool that applies directly (out of scope, would loosen the browser-session protection).

## Parts
1. Read surfaces: AC-1, AC-2, AC-8 (reading). Files: effective-approval core, access module, GET routes, effective route, MCP read tool, CLI read commands, tests above. Existing tests that asserted a `403` for reading with an API key are updated to the new contract.
2. Proposals: AC-3, AC-6, AC-7, AC-8 (proposing). `PUT` without a browser session and the MCP/CLI propose commands create the proposal; validation shared with `PUT`.
3. Approval page and apply: AC-4, AC-5, edge cases (two proposals, expiry, deleted target). Grant applies through the shared apply function and writes the audit entry with proposal metadata.
4. Docs: AC-9 settings reference in German and English.
