# operator-distinguishes-late-schedule-history-at-five-minute-boundary

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Verpasste Zeitpläne beiderseits der Fünf-Minuten-Grenze unterscheiden  
**Who:** Workflow operator  
**Given:** Signed v12.1.6 Engine, synthetic workflow, real system time, independent member identity and verified teardown on Managed Cloud.  
**When:** Stop the Engine before two genuine due times two minutes apart and restart it just past the five-minute cutoff for the earlier due time.  
**Read back through:** Signed Linux Engine and independent member HTTP schedule history  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. After one Engine restart, each workflow has exactly one successful execution attached to its original missed time. The earlier start, measured more than five minutes after its due time, is classified ran_late / late_start. The later due time starts within five minutes and is not classified as late_start.

Harness: [`qa/scheduler-recovery/journey.mjs`](../../../qa/scheduler-recovery/journey.mjs)
