# PROJ-9: Show every approval rule in one Rules table with its use in the last 7 days

## Context
- **Settings → Team & costs → Rules** already reads and changes workspace approval rules (`apps/cockpit/src/features/settings/ui/settings-rules.tsx`, `apps/cockpit/src/features/settings/external-approvals.tsx`, `apps/cockpit/src/api/approval-rules.ts`). It already has a search field, shows per row whether the rule is inherited (action → connector → driver → workspace) or set here, and holds the approval classes under `#approval-classes`.
- Two `<details>` sections in `external-approvals.tsx` (lines 287 and 344) still hide rows until they are opened.
- Approval cards and the approval page link to the deciding row with `change_url` = `/cockpit/settings?area=rules&rule_id=<id>` (`connector-call.ts`, `confirmation.ts`, `file-egress.ts`, `tool-approval-ui.ts`). The page opens the section and focuses the control, but nothing is highlighted.
- "Always allow this connector and action" on an Egress approval card saves a lasting rule (#1366). The chat card invalidates `APPROVAL_RULES_KEY` (`apps/cockpit/src/features/chat/ui/policy.tsx:121`).
- A held call stores its `confirmation_reason` with `rule_id` on the approval (`apps/engine/src/tools/approval.ts`). A call that a rule lets through without asking (`skip_reason` in `apps/engine/src/tools/policy.ts`) is not counted per rule today.
- PROJ-8 (#1678) adds change proposals from MCP, the CLI and HTTP that an administrator confirms in the browser.
- Replaces #1368. Follow-up of #1366 and PROJ-8.

Target: Settings

## User stories
- As an administrator, I want every rule that can decide a call on one screen without opening sections, so that I see at a glance what asks and what does not.
- As an administrator, I want to see how often each rule asked or let a call through in the last 7 days, so that I can tighten or loosen it with evidence.
- As an administrator coming from an approval card, I want to land on the deciding row and see it highlighted, so that I change the right rule.

## Acceptance criteria
- AC-1: The Rules area shows the approval classes and the workspace default on top, then drivers, connectors and single actions as rows of one table, each with its Ask / Don't ask control. No row that decides a call is hidden behind a collapsed section. Proof: a component test with three connectors and two actions finds every row without any click.
- AC-2: Each row shows whether its rule is set here or inherited, and from which level.
- AC-3: Each row shows how many calls it held for approval and how many it let through in the last 7 days. The engine records the deciding `rule_id` for both outcomes and returns the counts with the rules read; counts are per workspace only. Proof: an integration test makes one held and two allowed calls and reads 1 and 2 on the deciding row.
- AC-4: Searching for a connector or action name keeps matching rows visible with their effective state and moves focus to the first match.
- AC-5: Opening `?area=rules&rule_id=<id>` scrolls to the deciding row, focuses its control and highlights the row until the next interaction. An unknown `rule_id` shows the table with a short notice and no error.
- AC-6: After "Always allow this connector and action" on an approval card, the Rules table shows the changed row without a page reload, in the Cockpit and in the Desktop app.
- AC-7: An open change proposal from PROJ-8 is shown on its row with a link to its approval page.
- AC-8: From the Settings navigation, an administrator sets Egress for one connector to "Don't ask" in at most two clicks after opening **Rules**.
- AC-9: Keyboard-only operation works for search, controls and deep link; axe reports no WCAG 2.1 AA violations; German and English strings exist for every new text.
- AC-10: A Desktop smoke test opens Settings → Rules and finds the table. qa-runner screenshots at 375 and 1280 px are attached.

## Edge cases
- A workspace without connectors shows only the classes and the workspace default, with a short empty state.
- At 375 px the table becomes stacked rows; the control and the counts stay visible.
- A rule that was deleted after a card was shown: see AC-5.
- Counts for a rule that did not exist 7 days ago cover only its lifetime.

## Out of scope
- Reading and proposing rules over MCP, the CLI and HTTP (PROJ-8).
- Run rules for workflow versions (#1369).
- The personal rule **Ask before writing**.

## Decisions
- Extend the existing Rules area instead of building a second page.
- Counts come from recorded decisions with `rule_id`, not from parsing log text.

## Open questions
- None.
