# package-reject-stale-preview-after-target-change

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Einen veralteten Paketplan nach einer parallelen Zieländerung abweisen  
**Who:** Destination workspace owner  
**Given:** Managed Linux, independently initialized signed Engine processes, synthetic target draft and package, separate writer credential.  
**When:** Preview the incoming package, save a conflicting local draft through a second credential, try to apply the original preview, then refresh.  
**Read back through:** Cockpit Apply and Refresh, separate credential and target inventory HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Apply returns HTTP 409 and preserves the target draft and inventory. The new preview identifies the conflict.

Harness: [`qa/exploratory/cockpit-package-lifecycle/journey.mjs`](../../../qa/exploratory/cockpit-package-lifecycle/journey.mjs)
