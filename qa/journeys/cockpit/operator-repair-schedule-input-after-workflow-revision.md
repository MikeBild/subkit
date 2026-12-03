# operator-repair-schedule-input-after-workflow-revision

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A newly required workflow input holds the existing schedule without a failed execution. Adding that input makes the same schedule run.  
**Who:** Workflow schedule operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Approve a revision requiring batch, observe the missing-input hold, then supply the input on the same schedule.  
**Read back through:** Released HTTP schedule operations, signed Cockpit and independent HTTP workflow execution history  
**Status:** automated · suite `schedule-dispatch-isolation`

**Then (acceptance criteria):**

1. A newly required workflow input holds the existing schedule without a failed execution. Adding that input makes the same schedule run.

Harness: [`qa/exploratory/schedule-dispatch-isolation/journey.mjs`](../../../qa/exploratory/schedule-dispatch-isolation/journey.mjs)
