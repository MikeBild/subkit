# workflow-history-review-unsafe-rerun-without-duplicate-delivery

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Schreibenden Workflow erneut prüfen, ohne die Zustellung zu wiederholen  
**Who:** Workflow-Owner  
**Given:** Disposable workspace, one synthetic HTTP connector and two loopback receiver paths.  
**When:** Erfolgreichen Schreib-Lauf frisch öffnen und Review repeat auslösen.  
**Read back through:** Cockpit, documented HTTP API and independent loopback receiver  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Review repeat creates a linked prepared execution with held writes and delivers neither original POST again.

Harness: [`qa/workflow-approval-narrowing/journey.mjs`](../../../qa/workflow-approval-narrowing/journey.mjs)
