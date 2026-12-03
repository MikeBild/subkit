# usage-keep-current-month-budget-independent-of-selected-report-window

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Aktuelles Monatsbudget bei einem engeren Berichtsfenster richtig interpretieren  
**Who:** Workspace administrator  
**Given:** Isolated managed Linux and signed release with synthetic transformations or deterministic loopback model.  
**When:** Monat, letzte Woche und 24 h im Cockpit auswählen und die Budgetzeile mit dem unabhängigen Monatsendpunkt vergleichen.  
**Read back through:** Cockpit and independent signed runtime HTTP and fixture readbacks  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Aktuelles Monatsbudget bei einem engeren Berichtsfenster richtig interpretieren

Harness: [`qa/exploratory/usage-task-budget/journey.mjs`](../../../qa/exploratory/usage-task-budget/journey.mjs)
