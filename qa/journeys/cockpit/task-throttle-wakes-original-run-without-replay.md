# task-throttle-wakes-original-run-without-replay

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Aufgabenlauf nach vorübergehendem Anbieterlimit fortsetzen  
**Who:** Neues Workspace-Mitglied und Administrator  
**Given:** Signierte v12.1.6 auf Managed Linux und Chromium. Lokales deterministisches Modell und lesende Testabrufe. Zeitweilige providerbedingte HTTP 429; kein echter Anbieter, kein Budgetgrenzfall.  
**When:** Einen gebundenen Testabruf laufen lassen, Modell vorübergehend drosseln, wiederherstellen, den echten Scheduler abwarten und in neuer Mitgliedssitzung bestätigen.  
**Read back through:** Cockpit und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Der Lauf schläft bei einem vorübergehenden Anbieterlimit. Nach Erholung führt der Scheduler denselben Lauf ohne einen zweiten Start fort.

Harness: [`qa/exploratory/task-provider-review/provider-recovery.mjs`](../../../qa/exploratory/task-provider-review/provider-recovery.mjs)
