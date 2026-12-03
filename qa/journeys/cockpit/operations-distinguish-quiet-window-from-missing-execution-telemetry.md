# operations-distinguish-quiet-window-from-missing-execution-telemetry

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Ruhigen Betrieb von fehlenden Ausführungsdaten unterscheiden  
**Who:** Operations lead  
**Given:** Signierte v12.1.6 auf Managed Linux und Chromium mit zwei echten, lokal genehmigten Transformationsläufen. Keine externen Dienste. Der HTTP 503 wurde nur im Browser als Diagnosekontrolle erzeugt.  
**When:** Leere Übersicht lesen, zwei reale Workflow-Läufe mit einer freien Minute starten, Ausführungseinträge und Statistik mit der Übersicht vergleichen.  
**Read back through:** Cockpit und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Die Übersicht zeigt einen ruhigen Zeitraum, erfolgreiche und fehlgeschlagene Läufe. Die Statistik-API liefert chronologische Null-Buckets oder mit fill=none nur belegte Buckets.

Harness: [`qa/exploratory/execution-stats/journey.mjs`](../../../qa/exploratory/execution-stats/journey.mjs)
