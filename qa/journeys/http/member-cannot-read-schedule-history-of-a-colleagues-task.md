# member-cannot-read-schedule-history-of-a-colleagues-task

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A member sees the schedule history of their own scheduled task but never that of a colleague's task, so the colleague's runs, skips and holds stay private.  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** The workspace owner and a member each create a weekly task (schedule_cron) with their own key; the member reads GET /v1/tasks/{id}/schedule-occurrences of the owner's task, then of their own; the owner reads their own task's history; a separate admin key reads the owner's task; the Engine log is checked independently.  
**Read back through:** Engine HTTP API (member key, workspace owner key, admin reader key)  
**Status:** automated · suite `launcher-member-cannot-read-schedule-history-of-a-colleagues-task`

**Then (acceptance criteria):**

1. GET /v1/tasks/{id}/schedule-occurrences | task:read, and the task must be visible to you | Schedule history of a task, newest first." (Routes); the refusal is HTTP 403 or 404 without items, the visible history is {items, next_before, next_before_id}.
