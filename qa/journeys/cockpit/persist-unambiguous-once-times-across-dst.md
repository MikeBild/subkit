# persist-unambiguous-once-times-across-dst

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Einmalige Aufgabentermine über Zeitumstellungen speichern  
**Who:** Workspace-Mitglied  
**Given:** Signierte v12.1.6 auf Managed Linux und Chromium. Workspace London, Zeitplan Berlin, Browseranzeige UTC. Browseruhr nur für die Vorschau der täglichen Wiederholung gesetzt. Bei Speicherung lief die Engine mit echter Uhr. Keine Aufgabenausführung.  
**When:** Vier einzelne Termine vor und nach den Zeitumstellungen anlegen, speichern und erneut öffnen.  
**Read back through:** Cockpit, HTTP und CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Ein einmaliger Termin verwendet den gewählten lokalen Termin und zeigt den entsprechenden nächsten Start.

Harness: [`qa/exploratory/task-provider-review/dst.mjs`](../../../qa/exploratory/task-provider-review/dst.mjs)
