# operator-keeps-saved-schedule-input-on-unrelated-trigger-revision

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Gespeicherte Zeitplaneingabe bei unverändertem Trigger behalten  
**Who:** Workflow operator  
**Given:** Managed Cloud signed v12.1.6 Engine, separate member and scheduler execution readback, real recurring time and synthetic inputs.  
**When:** Activate the reviewed workflow revision with the same trigger and input schema, then reopen the saved plan and the real execution.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Activating an approved new workflow revision with the identical schedule trigger and input schema preserves previously saved workflow input and the next real due time runs the revised workflow using that input.

Harness: [`qa/scheduler-recovery/journey.mjs`](../../../qa/scheduler-recovery/journey.mjs)
