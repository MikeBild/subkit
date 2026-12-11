# Egress rules (#1366)

Contract: issue #1366 and the owner's 2026-12-11 scope decision. Workflow version authorization and revocation are unchanged.

## Cause

Full connector responses are forced to Ask in both `decideToolMode` and `runConfirmGate`, even for task runs. The gate can also attribute this decision to an Allow row. Response disclosure must be separated from read/write effects.

## Parts

1. Task-run classification (AC-3 task portion, AC-8 regression): remove Full as a reason to ask for `call_connector` inside a task run. Preserve write classification, explicit Ask, inline credentials and execution-data transfer. Files: conversation tool policies, confirmation gate and product tests. Verify the policy and database-backed gate, including external-call protection.
2. Egress policy and enforcement (AC-1, AC-2, AC-3 conversation portion, AC-6, AC-7, AC-8): extend the existing rule table with an independent Egress class; default Ask for every workspace, including legacy resources. Resolve workspace/driver/connector/action specificity independently of Read/Write. Determine external origin from trusted MCP/API-key caller context, never tool arguments. Require both the operational and disclosure decisions. Return structured reasons and audit every skipped confirmation with the deciding class, rule and actor. Preserve all unrelated guards. Test HTTP, MCP, CLI and in-app paths against real storage.
3. Administration and durable approval (AC-4, AC-5, AC-8): expose Egress in the existing Rules page and administrator-authorized audited mutation path. Approval's Always action creates an action-scoped row with no expiry or cap; revocation removes it. Test authorization, persistence, specificity and subsequent calls.
4. Documentation and UI proof (AC-9, AC-10): update both languages of when-subkit-asks and mcp-clients. Exercise the Rules and approval pages with qa-runner Playwright at 375/1280, keyboard and labelled controls. Keep the existing table layout; no settings parity or workflow Run-rule redesign.

Each part must pass factory checks before pushing. Until part 2 lands, external Full requests retain their existing Ask protection. Part 1 alone does not complete the issue.

## Part 2 continuation boundary

2a delivers the class-isolated JSON rule representation and governing-rule lookup, legacy connector Egress resolution, class-bound receipts, and confirmation-gate classification for trusted MCP/API-key callers versus browser/task context. Unclassified rows keep their existing operational semantics, including the personal Write default. Egress Allow gets a skipped-confirmation audit. Tests live in identity/core/approval-rule-match.test.ts, identity/external-approval-policy.test.ts and conversations/tests/task-full-read-gate.integration.test.ts.

2b must finish structured reasons across MCP/HTTP/CLI and skipped audits for all other deciding classes, add actual transport dispatch tests, and integrate the administrator mutation with the Rules UI. Do not expose classed rows through the existing API until the UI distinguishes them: its current matching and labels assume all rows are operational. The schema remains JSONB, so adding an optional class needs no database migration. No public administrator API or UI for Egress is delivered by 2a. Gate evaluation replaces the unconditional Full guard only for recognized contexts; unknown contexts and probe tools retain it. Pending: transport-level proof, decision-row links, durable approvals and parts 3–4.

## Part 2b backend delivery

The shared confirmation envelope now carries `{ class, rule_id, scope, change_url }`; the gate identifies Egress (including its implicit workspace Ask) and explicit operational rows. Built-in guards use class `guard`, their resolver name as rule ID, and scope `builtin`. The MCP adapter preserves the object. Protected calls retain their actual guard reason instead of blaming a matching Allow row. Operational and Egress rule skips are audited after successful prechecks. Existing authority and instruction audit paths now name class, rule ID and actor; MCP change-policy, prior-confirmation and connector-trust bypasses also emit the skipped-confirmation event.

Verification covers real PostgreSQL resolution, all four scopes, dispatch with a synthetic connector executor through the MCP adapter, and the existing MCP-over-HTTP confirmation lifecycle. Full live connector HTTP/API-key and CLI journeys remain to be exercised with administration. No Rules or approval UI is changed in this increment.

Next: implement part 3 as one coherent administration/UI change. The new `change_url` uses `/settings?area=rules&rule_id=<encoded ID>`; the Rules page must consume `rule_id`, select/focus the deciding row, and show implicit workspace Egress Ask before AC-2 is complete. Keep built-in guards distinct from editable rule rows. Add administrator-only Egress mutation and class-aware UI matching together, then action-scoped durable approvals. Finish part 4 docs and qa-runner UI evidence. The feature remains incomplete until those parts and actual transport journeys pass.

## Part 3a: administration and deciding rows

The existing administrator HTTP schema now preserves the Egress class. The Rules editor matches and inherits within the class, offers both operational and Egress controls at every existing scope, and shows implicit workspace Egress Ask. Egress coverage includes legacy connectors without adoption; operational adoption remains unchanged. Rule IDs remain compatible with the gate. The rule_id link opens ancestor details and focuses the deciding select. Existing administrator, tenant, revision, target and audit checks are retained. The API client is regenerated.

Next part 3b: durable approval choice, trusted deciding class in approval persistence and administrator-authorized action rule creation, with revocation and next-call tests. Part 4 remains bilingual reference documentation and qa-runner proof of both pages, plus the outstanding actual connector HTTP/API-key/CLI and internal conversation/task journeys. Part 3a browser inspection is not the final AC-10 qa-runner proof.


## Part 3b preparation and reference documentation

The confirmation gate now persists its structured deciding reason and, only for a resolved Egress Ask, the exact Egress connector/action target and policy revision in the encrypted approval preview. The portal parser retains these optional fields; older approvals remain readable. Tool arguments cannot supply them. Guard-only approvals have no durable Egress target. The two reference chapters now describe Egress in German and English, including default Ask for legacy resources, separate Read and Egress rules, internal reads, the AI-client changes switch, structured reasons and audits.

The durable choice is still pending. Add it with an atomic transaction: lock the pending approval and workspace policy, revalidate a live administrator browser session in the same tenant, reject expired/answered approvals and stale captured revisions, validate the captured target against the current connector, preserve all other rows, and write the action-scoped Egress Allow plus audit and approval decision together. Never derive the target from form data or parse the rule ID (which identifies the deciding scope, not necessarily the action). Preserve CSRF, existing approver restrictions and resume behavior. Older approvals without a captured target offer only the existing one-time decision. Test member/cross-tenant denial, stale revisions, repeated submissions, rollback, subsequent calls and revocation before exposing the choice. Final transport journeys and qa-runner UI evidence remain pending; documentation does not claim that the durable button has shipped.

## Durable approval delivery

The portal now offers administrators Allow once and Always allow this connector and action for approvals with trusted persisted Egress context. The latter uses the existing decision path inside a transaction that locks the workspace and approval, validates the live administrator session, checks the captured policy revision and current connector origin/driver, and saves an exact action-scoped Egress Allow row and audit with the grant. Other rows and adoption state are preserved. Replays, concurrent submissions, stale revisions, changed connectors, old approvals without context, non-admins and invalid sessions cannot create rules. Failure rolls back the grant and policy together. The portal retains CSRF, approver restrictions and resume handling and explains the durable outcome in both languages.

Verification in this increment includes real PostgreSQL policy resolution after the decision and revocation, actual portal HTTP submission, authorization/rollback regressions, and browser inspection at both widths. Remaining final verification: actual data-returning connector MCP/API-key/CLI and internal conversation/task journeys, complete skipped-audit path review, and qa-runner evidence of both Rules and approval pages together. The temporary approval-page browser fixture is build inspection, not a substitute for that final qa-runner proof.

Final transport work must include `apps/engine/src/api/operations/connector-call.ts`: its separate `/v1/connectors/{id}/call` handler currently resolves operational policy only and returns `approval_required` separately from the tool dispatcher. Audit and test this path explicitly for API-key Egress, structured reasons and skips; do not infer coverage from the dispatcher tests. This was identified by source inspection during durable-approval work, not claimed as a passing transport journey.

## Direct API and live transport proof

The separate connector HTTP operation now enforces Egress for API-key, MCP OAuth and token-exchange callers. It keeps operational/write approval precedence, persists the trusted Egress target for durable decisions, returns structured reasons in approval-required details, and verifies both class-specific receipts immediately before dispatch. Explicit rule skips are audited with class, rule ID and actor. Browser sessions remain internal. Product regressions exercise real upstream HTTP data, legacy defaults, revocation, action specificity, operational Ask and internal browser reads. A real MCP client test covers Full Ask/Allow/revocation and Shape without values.

Final verification includes browser proof of Rules and the durable approval page at 375/1280 in light/dark, using the qa-runner Playwright receipt reporter without modifying a journey or its expectations. The browser flow follows the deciding-row link, uses keyboard controls and durable submission, and verifies subsequent API data. These temporary harness files live outside the repository. No production identifier is renamed or removed in this increment.
