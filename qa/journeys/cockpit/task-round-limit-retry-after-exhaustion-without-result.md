# task-round-limit-retry-after-exhaustion-without-result

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Aufgabenlauf nach erschöpftem Rundenlimit erneut starten  
**Who:** Aufgabenoperator und Prüfer  
**Given:** Signierter v12.1.6-Engine, synthetisches Modell und echte tägliche Fälligkeit. Keine externe Verarbeitung.  
**When:** Aufgabe ohne rechtzeitiges Ergebnis ausführen, Limitmeldung lesen und Try again verwenden.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `task-budget`

**Then (acceptance criteria):**

1. Erster Lauf behält dokumentierten Limitfehler. Neuer Versuch hat eine neue ID und kann unabhängig beobachtet werden.

Harness: [`qa/task-budget/journey.mjs`](../../../qa/task-budget/journey.mjs)
