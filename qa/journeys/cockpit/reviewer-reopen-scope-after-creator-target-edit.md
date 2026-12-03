# reviewer-reopen-scope-after-creator-target-edit

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Geänderten Zugriffsumfang eines fremden Entwurfs prüfen  
**Who:** Workflow reviewer  
**Given:** Signierte v12.1.6 auf Managed Linux. Zwei getrennte Cockpit-Sitzungen eines Mitglieds und eines Administrators. Synthetische Definitionen ohne externe Ausführung.  
**When:** Geänderten Zugriffsumfang eines fremden Entwurfs prüfen und Zustand unabhängig über HTTP lesen.  
**Read back through:** Cockpit und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Beim erneuten Öffnen der Prüfung zeigt Cockpit das tatsächliche Ziel und die Lese-/Schreibgrenze des aktuellen Entwurfs.

Harness: [`qa/exploratory/multi-user-workflow-design/journey.mjs`](../../../qa/exploratory/multi-user-workflow-design/journey.mjs)
