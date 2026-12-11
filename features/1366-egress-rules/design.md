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
