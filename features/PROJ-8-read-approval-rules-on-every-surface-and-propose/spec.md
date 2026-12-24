# PROJ-8: Read approval rules on every surface and propose changes that an administrator confirms in the browser

## Context
- Workspace approval rules live behind `GET` and `PUT /v1/workspace/approval-rules` (`apps/engine/src/api/operations/external-approvals.ts`). A rule row has `area` (`workspace` or a driver), `connector_id`, `operation`, `mode` (`ask` or `allow`) and an optional `class: "egress"` (#1366). `PUT` takes `expected_tenant_id`, `revision` and `adopt`, answers `409` on a stale revision and `422` on an unknown target, and writes `workspace.external_approvals_changed` with the old and new rules.
- "How often SubKit asks" lives behind `GET` and `PUT /v1/workspace/approval-classes` with the classes `subkit_changes`, `sign_in`, `connector_changes`, `settings_rights`, `runs` and `delete_revoke`, audited as `workspace.approval_classes_changed`.
- Both read and write routes require an administrator browser session (`requireBrowserSession` in `apps/engine/src/api/operations/browser-session.ts`). Every other caller gets `403 human_confirmation_required`. This is deliberate: an AI client or an API key must not loosen its own approval rules.
- The Cockpit already reads and changes both under **Settings → Team & costs → Rules** (`apps/cockpit/src/features/settings/ui/settings-rules.tsx`, `apps/cockpit/src/api/approval-rules.ts`).
- MCP has `subkit_settings` and `subkit_update_setting` for runtime settings only (`apps/engine/src/mcp/tools/settings.ts`). The CLI has `subkit settings list|get|set` (`apps/subkit/src/commands/settings.ts`). Neither reaches approval rules. The runtime setting `egress.mode` is network egress and is unrelated to the Egress rule class.
- Held actions already use one approval flow: `409 approval_required` with `approval_id` and `approval_url`, a person decides in the browser, the client continues with `confirm_tool_call` (`apps/engine/src/tools/approval.ts`, `apps/engine/src/api/operations/connector-call.ts`).
- Follow-up of #1366. #1368 (one Rules table) and #1369 (version confirmations as Run rules) build on this.

Target: Settings

## User stories
- As an administrator working in an AI client or the terminal, I want to see which approval rules apply, so that I can explain why SubKit asks or does not ask.
- As an administrator, I want to prepare a rule change from any surface and confirm it once in the browser, so that I do not have to rebuild it by hand in the Cockpit.
- As a workspace owner, I want no AI client or API key to be able to loosen approval rules without a person confirming it in the browser.

## Acceptance criteria
- AC-1: Administrators can read workspace approval rules and approval classes over MCP, HTTP with an API key or MCP OAuth token, the CLI and the Cockpit. All four return the same rules, revision and effective mode for the same workspace. Proof: one parity test reads through each surface and compares the results.
- AC-2: Reading the effective rule for one target (connector and action) returns the deciding row and its level (action, connector, driver or workspace) for both the operational class and Egress, the same on every surface.
- AC-3: Over MCP, HTTP without a browser session and the CLI, a change to rules or approval classes is stored as a proposal and changes nothing yet. The answer is `409 approval_required` with `approval_id`, `approval_url` and a plain-language summary of the change; MCP and the CLI show the link.
- AC-4: The approval page shows the proposed change as old mode → new mode per row, with who proposed it and from which surface. Only an administrator in a browser session can approve it. Approving applies it exactly like `PUT` from the Cockpit; declining discards it.
- AC-5: An approved proposal writes the same `workspace.external_approvals_changed` or `workspace.approval_classes_changed` entry as a Cockpit change, plus the id of the proposal, the proposing actor and its surface. Proof: the parity test changes one rule through each surface and checks the same audit entry and the same decision for the next `call_connector`.
- AC-6: A proposal carries the revision it was made against. If the rules changed before approval, approving answers `409` and the page offers to propose again; nothing is applied.
- AC-7: Invalid input is refused with the same error code on every surface (`422` unknown target, the same validation errors as `PUT`), before any proposal is stored.
- AC-8: Non-administrators get the same refusal on every surface for reading and for proposing.
- AC-9: The settings reference documents reading and proposing per surface in German and English.

## Edge cases
- A proposal that only tightens a rule (allow → ask) still needs the browser confirmation, so the path stays one and the same.
- Two open proposals against the same revision: the second approval answers `409`.
- A proposal nobody decides expires with the same lifetime as other approvals.
- The connector or driver a proposal names was deleted before approval: approving answers `422`.

## Out of scope
- The personal rule **Ask before writing**.
- Changing approval rules directly with an API key or over MCP without a browser confirmation.
- The Rules table design (#1368) and Run rules for workflow versions (#1369).

## Decisions
- Option A: every surface reads; changes from MCP, the CLI and HTTP without a browser session are proposals that an administrator confirms in the browser. The browser-session requirement of `PUT` stays as it is.
- Reuse the existing approval flow and approval page instead of a new confirmation mechanism.

## Open questions
- None.
