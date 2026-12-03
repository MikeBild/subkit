# task-round-limit-review-result-on-last-turn

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Ergebnis aus der letzten erlaubten Aufgabenrunde prüfen  
**Who:** Aufgabenoperator und Prüfer  
**Given:** Signierter v12.1.6-Engine, synthetisches Modell und echte tägliche Fälligkeit. Keine externe Verarbeitung.  
**When:** Aufgabe mit Limit eins starten, Ergebnis und Review-Steuerung unabhängig lesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `task-budget`

**Then (acceptance criteria):**

1. Ein rechtzeitig in der letzten Runde fertiges Ergebnis ist prüfbar und wird nicht als Limitfehler markiert.

Harness: [`qa/task-budget/journey.mjs`](../../../qa/task-budget/journey.mjs)
