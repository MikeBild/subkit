# UI-21: Vault and Audit pages

The vault lists entries with an entity icon, name, meta and last use. The audit shows a timeline by day with kind icons, filter chips with counts, and details per kind with jumps to the related conversation, workflow or agent.

Target: Vault and Audit

## User stories

- As a workspace admin I want to trace an approval back to the conversation it came from, so that I can explain what happened.

## Acceptance criteria

- AC-1: Each vault row shows an entity icon, the name, its meta and its last use, and "+ Entry" opens the form for a new entry. Proof: test apps/cockpit/src/features/vault/page.test.tsx#each entry shows its icon, name, kind with masked hint and last use; test apps/cockpit/src/features/vault/model/view.test.ts#type chips count each kind and grouping follows the kind order; story apps/cockpit/src/features/vault/ui/vault-collection.stories.tsx#Rows; story packages/chat-catalog/src/react/VaultItemView.stories.tsx#Row
- AC-2: The audit timeline groups entries by day with kind icons and filter chips that show their counts. Proof: test apps/cockpit/src/features/audit/model/audit-kinds.test.ts#counts every kind and jumps to each recorded object; test apps/engine/src/audit/audit-kind.test.ts#every audit action has one of the known kinds; story packages/ui/src/organisms/timeline.stories.tsx#PlainAccentByKind
- AC-3: Opening an audit entry shows details by kind: run steps, approval effects, a change diff, a created entry, or an error with collapsed technical details. Proof: story apps/cockpit/src/features/audit/ui/audit-kind-detail.stories.tsx#Run; story apps/cockpit/src/features/audit/ui/audit-kind-detail.stories.tsx#Approval; story apps/cockpit/src/features/audit/ui/audit-kind-detail.stories.tsx#Change; story apps/cockpit/src/features/audit/ui/audit-kind-detail.stories.tsx#ErrorEntry
- AC-4: An approval from the first turn appears in the audit with its details, how it was confirmed (click, typed reply or workspace rule) and a jump to the workflow (#1170). Proof: journey chat-first-10-audit-shows-approval-from-first-turn
- AC-5: An audit entry of a deleted workflow still opens and shows that the workflow was deleted. Proof: journey chat-first-10-audit-entry-of-deleted-workflow
- AC-6: Every audit action shows a label; no entry shows the fallback label for an unknown action. Proof: test apps/cockpit/src/features/audit/model/audit-kinds.test.ts#in German and English, with and without a recorded name

## Edge cases

- A vault secret value is never shown in the list or in the audit details.

## Out of scope

- Exporting the audit.

## Open questions

- None.
