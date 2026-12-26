# PROJ-7: A late scheduled result delivered to the chat says why, and agent task schedules report missed runs

## Context
- Shipped with 14.18.0 (#1599): `schedule_occurrence` on executions over HTTP and MCP, the late-run sentence in the Cockpit run detail (German and English), the power-state reason, and one attention item per workflow schedule with missed runs. The Slack card already carries the sentence. This spec covers only what is still open.
- `apps/engine/src/scheduler/occurrence-window.ts:62-81` classifies a run as `ran_late` with `reason_code: "merged_missed" | "late_start"` and a `skipped_count`.
- `apps/engine/src/scheduler/workflow-schedule-sweep.ts:301-406` records held and skipped occurrences with reasons such as `input_required`, calendar gates, `failure_backoff` and `repeated_failures`.
- `apps/engine/src/scheduler/power-state.ts` defers background work, for example while the desktop computer sleeps.
- The Cockpit shows these states in the schedule history (`apps/cockpit/src/lib/i18n/automation.ts:130-140`, `features/operations/schedule-model.ts`).
- `apps/engine/src/api/operations/schedule-occurrences.ts` already exposes occurrences per schedule; extend it rather than adding a parallel operation.
- The attention feed lives in `apps/engine/src/operator/attention.ts`.

Target: Collections: Inbox, Workflows, Agents

## User stories
- As a workspace owner, I want a scheduled result that arrives late to say so and why, so that I do not act on it as if it were current.
- As a workspace owner, I want to know when planned runs did not happen at all, and what I can do about it.

## Acceptance criteria
- AC-1: Where a workflow delivers its result to the owner through the chat, the delivered message carries the late-run sentence from the run detail once, in the workspace language; an on-time run carries no sentence. Proof: test apps/engine/src/notifications/tests/late-run-dispatch.test.ts#a merged late workflow run carries the sentence once, an on-time run none; test apps/engine/src/notifications/tests/late-run-dispatch.test.ts#the sentence is in the workspace language
- AC-2: A schedule of an agent task with skipped or held occurrences since its last successful run gets one attention item with the count, the reasons and a link to the schedule, the same way workflow schedules do. The item clears after the next successful run and does not repeat items for failure streaks or automatic pauses. Proof: test apps/engine/src/operator/task-missed-attention.int.test.ts#many missed occurrences since the last success are one item with count, reasons and link; test apps/engine/src/operator/task-missed-attention.int.test.ts#the next successful scheduled run clears the item, a manual run does not
- AC-3: Another workspace never sees the new sentence or the new item, and a person who may not read the task sees no item for it; the inbox shows the sentence only to whoever may read notifications. Proof: test apps/engine/src/notifications/tests/late-run-dispatch.test.ts#AC-3: another tenant naming the same execution gets no sentence; test apps/engine/src/operator/task-missed-attention.int.test.ts#the owner and admins see the item, a colleague and another tenant do not

## Edge cases
- A schedule deleted after a late run: the delivered message still carries the sentence.
- Many missed occurrences of an agent task schedule: one item with the count, not one per occurrence.

## Out of scope
- Changing when or how occurrences are merged.
- Catch-up runs for skipped occurrences.
- Delivery channels other than the chat.

## Decisions
- Reuse the existing reason codes and the sentence already built for the run detail and the Slack card.

## Open questions
- None.
