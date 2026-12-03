# operator-avoids-repeating-a-scheduled-write-after-timeout

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Schreibeffekt nach Timeout einer geplanten Ausführung nicht wiederholen  
**Who:** Workflow operator  
**Given:** Managed Cloud signed v12.1.6 Engine, separate workspace member and receiver readback, real recurring time and synthetic inputs.  
**When:** Wait for the timed-out write and the next successful scheduled write, then reconcile stored executions with the external journal.  
**Read back through:** Cockpit, HTTP and independent synthetic receiver  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. With max_retries=0 and max_calls=1, a scheduled write with a delayed response changes the synthetic receiver once and times out without automatic duplicate effects. The next real due occurrence produces one separate successful effect.

Harness: [`qa/scheduler-recovery/journey.mjs`](../../../qa/scheduler-recovery/journey.mjs)
