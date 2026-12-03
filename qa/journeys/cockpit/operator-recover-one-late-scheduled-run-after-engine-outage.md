# operator-recover-one-late-scheduled-run-after-engine-outage

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Einen einzelnen Termin nach einem Engine-Ausfall verspätet nachholen  
**Who:** Workflow-Operator mit Workspace-Administratorrechten  
**Given:** Managed Cloud Linux, signed v12.1.6 Engine and bundled Cockpit, isolated Compose projects, genuine wall time, synthetic data and a loopback stock receiver.  
**When:** Einen aktiven stündlichen Plan anlegen, die Engine vor genau einer Fälligkeit anhalten und mehr als fünf Minuten danach wieder starten. Historie in frischer Cockpit-Sitzung und Ausführungsdetails über HTTP prüfen.  
**Read back through:** Cockpit und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. One missed time during Engine downtime starts once after restart, with its original due time and a late_start receipt.

Harness: [`qa/scheduler-recovery/journey.mjs`](../../../qa/scheduler-recovery/journey.mjs)
