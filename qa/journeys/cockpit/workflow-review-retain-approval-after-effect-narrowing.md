# workflow-review-retain-approval-after-effect-narrowing

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Workflow-Freigabe nach Entfernen eines externen Effekts weiterverwenden  
**Who:** Workflow-Owner  
**Given:** Disposable workspace, one synthetic HTTP connector and two loopback receiver paths.  
**When:** Zwei Empfängerpfade in Test freigeben, einen Pfad aus dem Entwurf entfernen und die neu geöffnete Version ohne weiteren Grant aktivieren und ausführen.  
**Read back through:** Cockpit browser session, documented HTTP API and independent loopback receiver  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Removing one reviewed external effect permits the newly published version to send its remaining approved request without another grant.

Harness: [`qa/workflow-approval-narrowing/journey.mjs`](../../../qa/workflow-approval-narrowing/journey.mjs)
