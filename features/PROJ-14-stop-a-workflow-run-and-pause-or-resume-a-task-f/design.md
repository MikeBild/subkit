# PROJ-14 design: stop a run, pause and resume a task from the chat and over MCP

## Components

Reused
- Operations `executions.cancel`, `task.pause`, `task.resume`; each gets a tool binding next to its HTTP binding.
- `toConversationTool`, `lazyTaskTool`, `outsideTaskRun`, the approval gate, `ToolBinding.prepare` and `precheck`.

New
- `execution/core/stop-answer.ts` (pure): what a stop did and the sentence that says so.
- `api/operations/task-pause.ts` (pure): the answers of pausing and resuming.
- `api/operations/http-refusal.ts`: a tool with this marker answers a missing permission with the HTTP code `forbidden`.
- `abortExecutionTool` in `conversations/tools/engine-api/executions.ts`: `abort_execution` over the cancel operation.
- `llm/runtime/unoffered-tools.ts`: the turn answers a call to a tool it does not offer. The model's request never lists these tools.

Changed
- `cancelExecutionRequest` says whether this call requested the stop (`{ applied }`) instead of `true`. HTTP still answers 202 without a body.
- Approval classes, palette, confirmation cards, action phrases, Cockpit tool names and card sentences, documentation (de, en).

## Types and functions (pure core)

```ts
stopOutcome(applied: boolean, status: ExecutionStatus):
  "stopped" | "stopping" | "already_stopping" | "already_finished" | "finished_first"
stopAnswer(execution_id, applied, status) -> { execution_id, outcome, status, changed, message }
pauseAnswer(task, was_paused) / resumeAnswer(task, was_paused, run) -> { task_id, name, paused, changed, message, cockpit_path }
```

## Edges

- PostgreSQL through the existing services; tests use the job's database, no fakes.
- `precheck` refuses an unknown or invisible run or task before a person is asked, with the code of the operation.

## Inputs and triggers

- Permissions `execution:abort`, `task:pause`, `task:resume` come from the operations (`executions.ts:493`, `tasks.ts:523`, `tasks.ts:553`).
- The final state of a running run is written by the worker that sees `abort_requested_at`; the tool reads the state after the operation and never assumes it.
- MCP catalog: `conversationToolProvider` lists `visible_when_readonly` writes in every mode, as for `run_workflow` and `abort_task_run`.

## Test plan

| Criterion | Test |
|---|---|
| AC-1, AC-2, AC-3, double stop | `stop-answer.test.ts`, `run-control-tools.integration.test.ts` (tool and HTTP side by side) |
| AC-4, AC-5, pause twice, resume active | `run-control-tools.integration.test.ts` |
| AC-6 | `run-control.mcp.test.ts` over a real MCP connection, `tasks.test.ts` |
| AC-7 | `run-control-tools.integration.test.ts` and `run-control.mcp.test.ts`: HTTP and tool codes compared |
| AC-8 | `task-run-palette.integration.test.ts`: a model call in the run's own turn, for all five task tools; `unoffered-tools.test.ts`; `run-control-tools.integration.test.ts` |
| AC-9 | `tasks.test.ts` |

## Decisions

- All three tools are in the product catalog: who may start a run there may also stop it.
- `forbidden` applies to the three new tools only; other tools keep `policy_denied` and `permission_denied`. The product-credential ceiling, which refuses every tool outside its list before permissions are read, also stays.
- The palette of a task run stays closed. The AI SDK rejects a tool it does not know before the run guard is asked, so the turn registers the task tools as callable and removes them from every request to the model. Rejected: offering tools in every run that can only refuse.
- The stop is recorded with the request source `chat` or `mcp`, not `api`.
- An answer about an open run names the state the operation returned; a sleeping run is not read as a paused task.
- Rejected: reading the run before the stop to tell whether it changed anything (two callers at once would both claim it).
