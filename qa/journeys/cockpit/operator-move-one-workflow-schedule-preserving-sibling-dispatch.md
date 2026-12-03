# operator-move-one-workflow-schedule-preserving-sibling-dispatch

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Moving one workflow schedule displaces its original due time while the unchanged sibling still dispatches there.  
**Who:** Workflow schedule operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Move only the selected schedule with the released HTTP update and independently read both real due times.  
**Read back through:** Released HTTP schedule operations, signed Cockpit and independent HTTP workflow execution history  
**Status:** automated · suite `schedule-dispatch-isolation`

**Then (acceptance criteria):**

1. Moving one workflow schedule displaces its original due time while the unchanged sibling still dispatches there.

Harness: [`qa/exploratory/schedule-dispatch-isolation/journey.mjs`](../../../qa/exploratory/schedule-dispatch-isolation/journey.mjs)
