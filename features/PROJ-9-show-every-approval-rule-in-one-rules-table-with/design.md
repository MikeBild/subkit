# PROJ-9 design: one Rules table with 7-day use per rule

## Components

Reused
- `identity/core/approval-rule-match.ts` `approvalRuleId` (engine) and `external-approvals-model.ts` `approvalRuleId` (Cockpit): one row id format `[egress|]area|connector|operation`, the same id every hold carries in `confirmation_reason.rule_id` and every deep link carries in `?rule_id=`.
- `identity/persistence/external-approval-policy.ts` `externalPolicyView`: the read model behind `GET /v1/workspace/approval-rules`.
- `tools/approval.ts` `requestApproval`: the one place every held call passes.
- The three let-through sites that already audit `tool_policy.confirmation_skipped` with a workspace `rule_id`: the chat/MCP gate (`conversations/confirmation.ts`), `POST /v1/connectors/{id}/call` (`api/operations/connector-call.ts`) and file egress (`http/routes/file-egress.ts`), plus the workflow cover (`recordWorkspaceRuleApproval`).
- Cockpit `useExternalApprovals` (query key `["external-approvals", tenant]`), `ExternalApprovals`, `RuleCoverage`.

New / changed
- `identity/core/rule-decisions.ts` (pure): `heldRuleId(reason)`, `ruleDecisionCounts(rows)`.
- `identity/persistence/rule-decisions.ts`: `recordRuleDecision(db, …)` writes the audit action `workspace.approval_rule_decided` with `{ rule_id, outcome }`; `readRuleDecisionCounts(db, tenant, since)` groups them per rule and outcome for one workspace.
- `GET /v1/workspace/approval-rules` answers `decisions: { [rule_id]: { held, allowed } }` for the last 7 days.
- Cockpit: the Rules editor becomes one always-open table (no `<details>`), each row with level/inherited text, Ask / Don't ask control, held / let-through counts, deep-link highlight, unknown-id notice, open-proposal link.
- Chat card "Always allow": also invalidates the external-approvals query so the table refreshes.
- AC-7 link: `POST /v1/workspace/approval-rules/proposals/{id}/link` (`openApprovalProposal`). Only an administrator browser session of the same workspace (`applyingAdministrator`). It calls `mintApprovalGrantUrl` with `tool: workspace_approval_change`, so only a still-open change proposal of this workspace gets a new token; the update replaces `portal_token_sha256`, so the proposer's link stops working and only the hash is stored. Answers `{ approval_id, approval_url, expires_at }`, `409 proposal_not_open` otherwise, and audits `approval.link_reissued`. The approval page stays the only place that decides; opening it decides nothing.
- Cockpit: **Open** on the proposal line of a row calls the endpoint (`proposal-link.ts`, `openProposal`) and opens the returned approval page; a closed proposal or a failure shows a short notice above the table.
- The open-proposal query lives in `db/open-approvals.ts` (`readOpenApprovals`), exported through `db/index.ts` and importing only the schema and the tenant scope, so `api/operations/approval-proposals.ts` holds no drizzle import (`vendor_sdk_in_adapters`) and no new file joins the engine's import cycle.

## Types and functions (pure core)

```ts
type RuleOutcome = "held" | "allowed";
type RuleDecisionCounts = Readonly<Record<string, { held: number; allowed: number }>>;
heldRuleId(reason: ConfirmationReason | undefined): string | null  // workspace rule reasons (class egress|read|write) only
ruleDecisionCounts(rows: { rule_id: string; outcome: string; count: number }[]): RuleDecisionCounts
```

Cockpit (pure, `external-approvals-model.ts` / `rules-table-model.ts`):
```ts
type RowLevel = "workspace" | "driver" | "connector" | "action";
type RowState = { kind: "set"; mode } | { kind: "inherited"; mode; from: RowLevel } | { kind: "default"; mode };
rowState(rules, target): RowState
rulesTableRows(view, search): Row[]   // classes/default first, then driver → connector → action
```

## Edges
- Audit log (`audit_log`, index `tenant_id, action, ts`): the record and the count query, always filtered by `tenant_id` (per workspace).
- HTTP: `getExternalApprovals` operation, tested through `createHttpTestServer`.
- Cockpit: React Query; component tests with Testing Library.
- Desktop: the Desktop app embeds the same Cockpit; the smoke test opens Settings → Rules.

## Inputs and triggers
- Held: `requestApproval` with a workspace-rule `confirmation_reason` → `recordRuleDecision(outcome: "held")` in the same transaction as the approval.
- Allowed: every site that lets a call through on a workspace rule → `recordRuleDecision(outcome: "allowed")` next to its `tool_policy.confirmation_skipped` entry.
- Counts: `ts >= now() - interval '7 days'`. A rule that is younger than 7 days has no older records, so its count covers its lifetime. No backfill of older let-through calls.

## Test plan
- `identity/core/rule-decisions.test.ts` — AC-3: which reasons count as held, folding rows into counts.
- `http/routes/workspace-rule-decisions.test.ts` — AC-3: one held and two allowed calls through `POST /v1/connectors/{id}/call`, `GET /v1/workspace/approval-rules` reads `{ held: 1, allowed: 2 }` on the deciding row; another workspace sees nothing; records older than 7 days are not counted.
- Cockpit `external-approvals.test.tsx` — AC-1 (three connectors, two actions, every row without a click), AC-2, AC-3 (counts on the row), AC-4 (search keeps matches, focus to first), AC-5 (highlight, unknown-id notice), AC-7, AC-8, AC-9 (German and English keys).
- Cockpit `policy` test — AC-6: Always allow invalidates the external-approvals query.
- `http/routes/workspace-proposal-link.test.ts` — AC-7: Open mints a fresh single-use link, the proposer's link stops working, opening approves nothing; only an administrator browser session of the same workspace; no link for a decided proposal, another kind of approval or an unknown id.
- Cockpit `proposal-link.test.ts` — AC-7: Open requests the link and opens it; closed and failed outcomes open nothing.
- Desktop smoke — AC-10: journey `desktop-settings-rules-shows-rules-table` (suite `desktop-nightly`, hosted macOS runner): Only on this Mac, Settings → Rules, the table's columns, and the bundled Engine answered `GET /v1/workspace/approval-rules`.

## Decisions
- Counts come from a dedicated audit action with `rule_id` and `outcome`, not from parsing log text and not from the encrypted approval preview.
- One audit action for both outcomes, so one grouped query answers both numbers.
- Rejected: a new table. The audit log already holds per-workspace, time-indexed records and the existing all-time `uses`.

## Parts
1. Engine counts — AC-3 (engine). Files: `identity/core/rule-decisions.ts`, `identity/persistence/rule-decisions.ts`, `audit/types.ts`, `tools/approval.ts`, `conversations/confirmation.ts`, `api/operations/connector-call.ts`, `http/routes/file-egress.ts`, `identity/persistence/external-approval-policy.ts`, `api/operations/external-approvals.ts`, OpenAPI types. Tested by the unit and HTTP integration tests above.
2. One table — AC-1, AC-2, AC-3 (display), AC-4, AC-5, AC-8, AC-9. Files: `apps/cockpit/src/features/settings/external-approvals*.ts(x)`, i18n catalogs. Tested by component tests.
3. Refresh, proposals, Desktop — AC-6, AC-7, AC-10. Files: `features/chat/ui/policy.tsx`, the row proposal link (open `workspace_approval_change` approvals naming the row's `rule_id`), Desktop smoke test, qa-runner screenshots.
