# UI-8: Preview judged against the current requirement (F018)

The preview judge reads the requirement the person chose last, not the goal written when the workflow was first authored.

Target: Chat

## User stories

- As a workspace member I want the preview to check what I asked for most recently, so that a changed requirement does not fail an otherwise good preview.

## Acceptance criteria

- AC-1: After the person changes the requirement, the preview verdict is judged against the new requirement and the judge prompt contains it. Proof: test apps/engine/src/conversations/tools/dry-run-workflow/judge-goal-freshness.integration.test.ts#the preview is judged against the requirement the person chose after authoring

## Edge cases

- Without a changed requirement the judge keeps the confirmed goal.

## Out of scope

- Changes to the judge prompt beyond the requirement it reads.
- Showing the verdict on the final-run card as advice that never blocks the save; target 14.11.1, see UI-24.

## Open questions

- None.
