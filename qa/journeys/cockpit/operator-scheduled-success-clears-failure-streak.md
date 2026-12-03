# operator-scheduled-success-clears-failure-streak

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Die Fehlerzählung nach einem erfolgreichen Termin neu beginnen  
**Who:** Workflow-Operator mit Workspace-Administratorrechten  
**Given:** Managed Cloud Linux, signed v12.1.6 Engine and bundled Cockpit, isolated Compose projects, genuine wall time, synthetic data and a loopback stock receiver.  
**When:** Einen aktiven Minutenplan anlegen und die Bestandsdaten im synthetischen Dienst für den dritten und sechsten Termin bereitstellen. Fälligkeiten, Ausführungen, Empfangsjournal und neu geöffnete Cockpit-Historie abgleichen.  
**Read back through:** Cockpit, HTTP und isolierter Loopback-Empfänger  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Two failed scheduled runs, one scheduled success, then two failures and a final success proceed at consecutive due minutes without backoff.

Harness: [`qa/scheduler-recovery/journey.mjs`](../../../qa/scheduler-recovery/journey.mjs)
