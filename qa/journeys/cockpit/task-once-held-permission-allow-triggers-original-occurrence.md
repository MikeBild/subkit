# task-once-held-permission-allow-triggers-original-occurrence

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Wegen fehlender Freigabe gehaltenen Auftrag nachträglich zulassen  
**Who:** Mitglied  
**Given:** Einmalige Termine im echten Scheduler, synthetisches Offline-Modell und unabhängiges HTTP-Readback. Zeitangaben in MEZ.  
**When:** Einmalige Aufgabe ohne Dauerfreigabe fällig werden lassen, danach im Cockpit Allow wählen und den ursprünglichen Termin unabhängig lesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Der Termin bleibt ohne Freigabe mit grant_required gehalten. Nach Allow startet derselbe Termin genau einmal automatisch.

Harness: [`qa/exploratory/task-scheduled-resume/journey.mjs`](../../../qa/exploratory/task-scheduled-resume/journey.mjs)
