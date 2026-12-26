# PROJ-7 design

Binding owner answer (issue #1673, option 1): the late-run sentence goes on every
`execution.succeeded` chat notification of a scheduler run (all chat platforms and the
local inbox), resolved by `execution_id`, and on `task_run.result_ready` where the Slack
card does not already carry it. No new result delivery.

## Components

- **New** `apps/engine/src/notifications/late-run-note.ts`
  - pure `lateRunSubject(event)`: which run an event stands for
    (`execution.succeeded` + `execution_id` → execution, `task_run.result_ready` +
    `task_run_id` → task run, anything else → none).
  - pure `lateRunSentence(run, locale)`: the run-detail/Slack sentence
    (`slackDecisionCopy(locale).ranLate` + `latenessText`) for a `ran_late` occurrence,
    `null` for on-time, held, skipped or missing occurrences.
  - `readLateRunNote(db, event)`: tenant language + `readRunOccurrences` (tenant-scoped)
    → sentence or `null`.
- **Changed** `notifications/slack-decision-card.ts`: `lateRunLine` is replaced by
  `readLateRunNote`, so card and plain text share one sentence.
- **Changed** `notifications/service.ts` (`dispatchEvent`): reads the note once per event
  (only when a rule matched; a read failure is logged and the plain notification is sent).
  Per delivery: when a Slack card is built, the card carries the note (its `detail`);
  otherwise the note is appended to `text` on its own line. The note is also added to
  `notification.event_payload` as `late_run` so the local inbox keeps it.
- **Changed** `webhooks/events/catalog.ts`: `execution.succeeded` is actionable for the
  local inbox only when its notification payload carries `late_run` (on-time successes
  stay out of the inbox as today; outbound webhooks never see `late_run`).
- **New** `readMissedTaskRuns(db, tenant_id, task_ids)` in
  `scheduler/schedule-occurrences.ts` (exported via `scheduler/public/missed-runs.ts`),
  the task twin of `readMissedScheduleRuns`.
- **Changed** `operator/task-attention.ts`: lowest-priority finding
  `schedule_runs_missed` for a task with missed runs.
- **Changed** Cockpit: the task reason codes (`grant_exhausted`, `grant_fingerprint_mismatch`,
  `owner_unavailable`, `ai_access_missing`) get a sentence in both languages, so the item names
  its reasons; the missed-runs sentence names the subject first and ends with one full stop.
- **Changed** `subkit notifications inbox list`: a `note` column appears when an entry
  carries `late_run`.

## Types and functions

```ts
type LateRunSubject = { kind: "execution"; id: string } | { kind: "task_run"; id: string };
lateRunSubject(event: NotificationEvent): LateRunSubject | null
lateRunSentence(run: RunOccurrence | undefined, locale: "de" | "en"): string | null
readLateRunNote(db: Db, event: NotificationEvent): Promise<string | null>

interface MissedTaskRuns { task_id: string; count: number; since: string; reasons: string[] }
readMissedTaskRuns(db, tenant_id, task_ids: readonly string[]): Promise<Map<string, MissedTaskRuns>>
```

Missed task runs: occurrences of the task in state `skipped`/`held`, calendar exclusions
left out (as for workflows), with no task run started by the schedule (`trigger <> 'manual'`)
in state `result_ready` or `completed` created after the occurrence's `last_due_at`.
Count = sum of `skipped_count`, reasons = distinct reason codes.

## Edges

- DB through drizzle; tests run against the job's PostgreSQL (`createTestDb`).
- Chat adapters are faked with `FakeAdapter` (Slack) and a non-Slack fake; the local inbox
  uses the real `SubkitCliAdapter`.

## Inputs and triggers

- `execution.succeeded` reaches `dispatchEvent` from `webhooks/outbound/fanout.ts` with
  payload `{ execution_id, workflow_id, duration_ms }` (`webhooks/events/catalog.ts:204`).
- Scheduler executions get their occurrence row with `execution_id` from
  `scheduler/workflow-schedule-sweep.ts:283`; task runs with `task_run_id` from
  `scheduler/task-sweep.ts:72`. Manual runs have no occurrence, so they never get a note.
- `schedule_occurrences.schedule_id` has no foreign key (`db/schema/schedule-occurrences.ts`),
  so deleting the schedule keeps the occurrence and the sentence.
- Task held/skipped occurrences come from `task-sweep.ts:88-95`; `readTaskAttention` is
  called by `operator/attention.ts` under the `tasks` source (`task:read`, owner scope for
  non-admins).

## Test plan

- `notifications/tests/late-run-dispatch.test.ts` (DB):
  - AC-1: a `ran_late`/`merged_missed` scheduler execution delivered to a non-Slack chat
    carries the sentence once, in the workspace language; an on-time run carries none.
  - AC-1: Slack `task_run.result_ready` keeps the sentence in the card only; a non-Slack
    platform gets it in the text.
  - AC-1: the local inbox keeps a late `execution.succeeded` with `late_run`, drops an
    on-time one.
  - Edge: the sentence survives deleting the schedule.
  - AC-3: an occurrence of another tenant gives no sentence.
- `notifications/late-run-note.test.ts`: pure tests for `lateRunSubject`, `lateRunSentence`, `withLateRunNote`.
- `operator/task-missed-attention.int.test.ts` (DB):
  - AC-2: one item with count, reasons and link for many missed occurrences;
    calendar exclusions are none; the next successful scheduled run clears it;
    a failed latest run or a paused task gives no missed item.
  - AC-3: another tenant and a non-owner see nothing.

## Decisions

- Note on the plain text rather than a new card for every platform: smallest change that
  reaches all platforms; Slack's existing card stays the single carrier on Slack.
- No change to `execution.succeeded` webhook payloads: the note is a chat concern.
- Task item keeps the task item id `task:<id>`: one item per task, like every task finding.
