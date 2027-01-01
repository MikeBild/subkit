# PROJ-14: Stop a workflow run and pause or resume a task from the chat and over MCP

## Summary

The chat and MCP clients can start workflow runs and tasks. They cannot stop a workflow run or pause a task, while the HTTP API, the CLI and the Cockpit can. This feature adds the three missing tools on top of the existing operations `executions.cancel`, `task.pause` and `task.resume`.

## User stories

- As an operator in the chat I want to stop a run that I started by mistake, so that it does no further work.
- As a task owner in an AI client I want to pause a task for a while and resume it later, so that I do not have to switch to the Cockpit.

## Acceptance criteria

- AC-1: The tool `abort_execution` stops a queued or running workflow run and leads to the same final state and the same audit action as `POST /v1/executions/{id}/cancel`.
- AC-2: For a run that has already finished, `abort_execution` changes nothing and the answer says that the run had already finished.
- AC-3: The answer of `abort_execution` says that steps which already ran are not undone. It never claims that a write was reversed.
- AC-4: The tools `pause_task` and `resume_task` have the same effect as the HTTP operations. After a pause the Cockpit and the CLI show the task as paused and no scheduled run starts; an open run sleeps and continues after the task is resumed.
- AC-5: Pausing and resuming leave the standing permission of the task unchanged: after `pause_task` and `resume_task`, `GET /v1/tasks/{id}` returns the same standing permission as before.
- AC-6: `abort_execution` belongs to the approval class “Rerunning and stopping runs”. `pause_task` and `resume_task` belong to “Changes in SubKit”. Each asks or runs according to the workspace setting of its class, and a run without a question is audited as today.
- AC-7: Missing permission, a run or task of another workspace and a run the person may not see are refused in the same way as over HTTP: the tool returns the same error code that the HTTP API returns for the same call.
- AC-8: A call to `pause_task` or `resume_task` from inside a task run is refused with `task_tool_unavailable_in_run`.
- AC-9: The description of `abort_task_run` names `pause_task` instead of sending people to the Cockpit.

## Edge cases

- Stopping the same run twice gives one stop and one clear answer that it is already stopping or finished.
- Pausing a paused task or resuming an active task changes nothing and says so.

## Out of scope

- Stopping several runs in one call.
- New behavior of the HTTP API, the CLI or the Cockpit.

## Decisions

- The tools reuse the existing operations; there is no second implementation.
- The tool catalog stays within its size budget. Descriptions are short.
- Action phrases and documentation exist in German and English.

## Open questions

- None.
