# PROJ-10 design: Run rows for confirmed workflow versions

## Components

Reused
- `workflows/persistence/authority-environment-summary.ts` `loadWorkflowAuthorityEnvironments`: the same prod summary the workflow list and **Confirmed workflows** use (ready approval first, otherwise the newest). The Run row shows exactly what that summary chooses, so dev approvals and approvals superseded by a newer ready one never appear.
- The approval record `workflow_execution_authorities` (`created_by`, `effect_manifest`, `target_constraints`, `valid_until`, `max_runs`): read only, no migration.
- `workflows/execution-authorities.ts` `previewWorkflowAuthority`: the current version's effect manifest, needed only for rows that ask again.
- `POST /v1/workflows/{id}/execution-authorities/{authority_id}/revoke`: the existing **Revoke**.
- `GET /v1/workspace/approval-rules` (PROJ-9 read model of the Rules table) and Cockpit `RulesTable` with its `?rule_id=` deep link (focus + highlight + unknown notice).

New / changed
- `packages/shared/src/run-rules.ts` (pure): Run row facts and the plain asks-again reasons.
- `db/run-rules.ts` `readRunRules(db, tenant, ports)` (exported through `db/index.ts`, importing only the schema, so no new file joins the engine's import cycle; the operation injects `loadWorkflowAuthorityEnvironments` and `previewWorkflowAuthority` as ports): one Run row per workflow with a prod approval that is ready (`confirmed`) or that needs a fresh decision (`asks_again`); revoked approvals are not listed (Revoke removes the row, as today).
- `GET /v1/workspace/approval-rules` answers `runs: RunRule[]`.
- `tools/policy.ts` `runConfirmationReason(rule_id)` → `{ class: "run", rule_id, scope: "workflow", change_url: "/cockpit/settings?area=rules&rule_id=<rule_id>" }`; `ConfirmationReason.scope` and the stored approval schema gain `"workflow"`.
- `workflows/persistence/authority-environment-summary.ts` `runRuleIdFor(db, tenant, workflow_id, environment)`: the approval id the summary chooses for that environment, else the workflow id.
- Workflow-run confirmations carry the reason: `runConfirmGate` (chat and MCP `run_workflow`, input `run_rule_id`) and `openHeldWritesApproval` (the `wf_<slug>` held-writes card) pass it into `requestApproval`, so the card, the approval page and `needs_confirm` all name it. The approval page links a `run` reason to its Run row.
- Cockpit: `RulesTable` gets a **Runs** group (`<tbody>`) with one row per Run rule: name and version, “Confirmed by … · since … · until …/until revoked · n runs left”, covered reads, writes and targets (first three, “+n more” as a disclosure with the full list), state “Confirmed” or “Asks again: <reason>”, and **Revoke** (confirm dialog) or **Open workflow**. The row's control carries `id="approval-rule-<authority id>"`, so the PROJ-9 deep link lands on it. Settings shows the separate **Confirmed workflows** list only when the Rules table is not shown (non-administrators).
- i18n keys in German and English; `when-subkit-asks` (en/de) names the row fields and the `class: "run"` reason.

## Types and functions (pure core)

```ts
type RunRuleState = "confirmed" | "asks_again";
type AskAgainReason =
  | { kind: "new_write" | "new_read"; target: string }
  | { kind: "model_call" }
  | { kind: "new_version"; version: number | null }
  | { kind: "expired" } | { kind: "used_up" };
interface RunRule { rule_id; workflow_id; workflow_name; version; state; confirmed_by: string | null;
  since; until; max_runs; remaining_runs; reads: string[]; writes: string[]; targets: string[];
  reasons: AskAgainReason[] }
coveredEffects(manifest, targets): { reads: string[]; writes: string[]; targets: string[] }
askAgainReasons(approved: Manifest, current: Manifest | null, summary): AskAgainReason[]
runRuleFor(summary, record, workflow, people, current): RunRule | null   // null for revoked/missing/dev
runConfirmationReason(rule_id): ConfirmationReason
```

Cockpit (`run-rules-model.ts`): `visibleTargets(targets, 3) → { shown, more }`, `runRuleMatches(run, search)`.

## Edges
- DB reads in `readRunRules` / `runRuleIdFor`, tested against the job's PostgreSQL through the HTTP test server (`workflow-authorities-fixtures.ts`).
- `previewWorkflowAuthority` failures make the row ask again with `new_version` (no crash).
- Cockpit: React Query + Testing Library with a mocked `GET /v1/workspace/approval-rules`.

## Inputs and triggers
- Prod summary: `loadWorkflowAuthorityEnvironments` (`workflows/persistence/authority-environment-summary.ts:16`) — the source of `authority_environments.prod` in the list (`workflow-representation.ts:199`).
- Confirmer: `created_by` set from the granting principal (`workflows/execution-authorities.ts:557`); unknown user → `confirmed_by: null` → “former member”.
- Targets: `target_constraints.targets` written at grant (`execution-authorities.ts:538-552`).
- Workflow-run confirmations: `runConfirmGate` (`conversations/confirmation.ts`) called from `invoke/gate.ts` and `tools/dispatcher.ts`; held writes from `synthetic-workflow-tools.ts:345` → `openHeldWritesApproval`.

## Test plan
- `packages/shared/src/run-rules.test.ts` — AC-1: covered reads/writes/targets from a stored manifest; AC-3: “writes to a new target” from the manifest difference; edge cases: former member, revoked/dev not listed.
- `http/tests/workflow-run-rules.test.ts` — AC-1: a confirmed prod version is a Run row with confirmer and effects, the dev one is not; AC-2: confirm, revoke, run → one held run and one open confirmation, the row is gone; AC-3: a new active version with a new write target asks again with the reason; AC-5: `runs=allow` never covers an unconfirmed, revoked, expired or invalidated version (one test each); AC-4: the held-run confirmation carries `class: "run"`, the approval id and the change URL.
- `tools/policy-run-reason.test.ts` and `http/routes/tool-approval-action-ui.test.ts` — AC-4: `runConfirmationReason` shape.
- Cockpit `run-rules.test.tsx` and `run-rules-model.test.ts` — AC-1 row content, “+n more”, former member; AC-3 asks-again text; AC-4 the Run row carries the control the deep link focuses; AC-7 German and English keys. AC-2 Revoke reuses the existing revoke endpoint, proven by the engine test.
- AC-6: the UI-24 tests stay unchanged and green (`git diff main -- '*ui-24*'` empty; affected tests run them).

## Decisions
- Run rows travel with `GET /v1/workspace/approval-rules` (the Rules table's read model) instead of widening the workflow list for every caller.
- Revoked approvals leave the table: Revoke ends the row, the next run asks again under **Held runs**.
- Rejected: a new rule type or table (spec decision); a `runs` class override for versions (spec decision).
