# persona-schedule-planner

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Pause and resume an existing development schedule  
**Who:** Workflow schedule planner  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Create a future UTC synthetic schedule, pause and reread it, then resume and reread it.  
**Read back through:** Released CLI schedule commands  
**Status:** automated · suite `personas`

**Then (acceptance criteria):**

1. Paused and resumed states are each persisted. Pause and resume neither duplicate the schedule nor change the cron.

Harness: [`qa/personas/personas.json`](../../../qa/personas/personas.json)
