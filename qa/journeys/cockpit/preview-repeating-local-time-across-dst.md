# preview-repeating-local-time-across-dst

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Tägliche Aufgabenvorschau über Zeitumstellungen prüfen  
**Who:** Workspace-Mitglied  
**Given:** Signierte v12.1.6 auf Managed Linux und Chromium. Workspace London, Zeitplan Berlin, Browseranzeige UTC. Browseruhr nur für die Vorschau der täglichen Wiederholung gesetzt. Bei Speicherung lief die Engine mit echter Uhr. Keine Aufgabenausführung.  
**When:** Tägliche Vorschau zu vier Browser-Zeitpunkten prüfen und mit echter Browser- und Engine-Uhr speichern.  
**Read back through:** Cockpit, HTTP und CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Eine tägliche Aufgabe verwendet die gewählte Zeitzone und zeigt den nächsten Start.

Harness: [`qa/exploratory/task-provider-review/dst.mjs`](../../../qa/exploratory/task-provider-review/dst.mjs)
