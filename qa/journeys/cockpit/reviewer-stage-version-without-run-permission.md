# reviewer-stage-version-without-run-permission

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Eine Version ohne Ausführungsgenehmigung übernehmen  
**Who:** Workflow reviewer  
**Given:** Signierte v12.1.6 auf Managed Linux. Zwei getrennte Cockpit-Sitzungen eines Mitglieds und eines Administrators. Synthetische Definitionen ohne externe Ausführung.  
**When:** Eine Version ohne Ausführungsgenehmigung übernehmen und Zustand unabhängig über HTTP lesen.  
**Read back through:** Cockpit und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Apply only übernimmt die gewählte Version, erteilt keine Ausführungsberechtigung und startet keinen Lauf.

Harness: [`qa/exploratory/multi-user-workflow-design/journey.mjs`](../../../qa/exploratory/multi-user-workflow-design/journey.mjs)
