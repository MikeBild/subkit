# task-daily-due-run-proceeds-with-previous-result-unresolved

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Täglichen Aufgabenlauf trotz offener früherer Prüfung ausführen  
**Who:** Aufgabenoperator und Prüfer  
**Given:** Signierter v12.1.6-Engine, synthetisches Modell und echte tägliche Fälligkeit. Keine externe Verarbeitung.  
**When:** Dauerfreigabe bestätigen, manuelles Ergebnis ungeprüft lassen und echten täglichen Termin bis zum unabhängigen Ergebnis beobachten.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `task-budget`

**Then (acceptance criteria):**

1. Täglicher Termin erzeugt einen eigenen Cron-Lauf und lässt das frühere Ergebnis offen.

Harness: [`qa/task-budget/journey.mjs`](../../../qa/task-budget/journey.mjs)
