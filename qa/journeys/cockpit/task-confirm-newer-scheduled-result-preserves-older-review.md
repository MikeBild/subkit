# task-confirm-newer-scheduled-result-preserves-older-review

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Neueres geplantes Ergebnis bestätigen und ältere offene Prüfung derselben Einrichtung mitschließen  
**Who:** Neues Workspace-Mitglied und Administrator  
**Given:** Signierte v12.1.6, Managed Cloud Linux und Chromium. Deterministischer Loopback-Modellanbieter; SKU-Prüfung ist lesend. Der geplante Fall beobachtet echte UTC-Fälligkeit. Keine Produktionsdaten.  
**When:** Ungeprüften manuellen Lauf stehen lassen, reale Fälligkeit abwarten und die aktuelle Prüfung bestätigen.  
**Read back through:** Cockpit und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Die Bestätigung des aktuellen Ergebnisses schließt den geplanten Run als bestätigt ab; der ältere offene Run derselben Einrichtung schließt beim nächsten Scheduler-Durchlauf von selbst ab und verweist auf den bestätigten Run.

Harness: [`qa/exploratory/task-provider-review/scheduled.mjs`](../../../qa/exploratory/task-provider-review/scheduled.mjs)
