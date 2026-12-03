# operations-reconcile-workflow-status-groups-to-run-ids

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Ausführungsfehler dem richtigen Workflow und Berichtsfenster zuordnen  
**Who:** Operations lead  
**Given:** Isolated managed Linux and signed release with synthetic transformations or deterministic loopback model.  
**When:** Nach Workflow und Laufstatus gruppieren, den fehlgeschlagenen Schritt unabhängig öffnen und die Cockpit-Perioden abgleichen.  
**Read back through:** Cockpit and independent signed runtime HTTP and fixture readbacks  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Ausführungsfehler dem richtigen Workflow und Berichtsfenster zuordnen

Harness: [`qa/exploratory/reporting-attribution/journey.mjs`](../../../qa/exploratory/reporting-attribution/journey.mjs)
