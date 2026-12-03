# workflow-history-refuse-rerun-after-archive

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Rerun nach Workflow-Archivierung zurückweisen und Originallauf erhalten  
**Who:** Workflow-Owner  
**Given:** Disposable workspace, one synthetic HTTP connector and two loopback receiver paths.  
**When:** Workflow archivieren, Originallauf frisch in Cockpit öffnen und Rerun auslösen.  
**Read back through:** Cockpit, documented HTTP API and independent loopback receiver  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Cockpit refuses rerun after archival. The original execution remains readable and no new run or delivery is created.

Harness: [`qa/workflow-approval-narrowing/journey.mjs`](../../../qa/workflow-approval-narrowing/journey.mjs)
