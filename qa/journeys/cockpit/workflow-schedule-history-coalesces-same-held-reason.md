# workflow-schedule-history-coalesces-same-held-reason

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Wiederholt gehaltene Termine in einem gezählten Verlaufseintrag lesen  
**Who:** Workflow-Owner  
**Given:** Disposable workspace, one synthetic HTTP connector and two loopback receiver paths.  
**When:** Workflow ohne Freigabe planen, nach mehreren Terminen pausieren und Schedule history frisch öffnen.  
**Read back through:** Cockpit, documented HTTP API and independent loopback receiver  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Multiple real schedule times held for the same missing approval appear as one counted history entry without any execution or receipt.

Harness: [`qa/workflow-approval-narrowing/journey.mjs`](../../../qa/workflow-approval-narrowing/journey.mjs)
