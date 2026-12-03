# usage-separate-human-directed-task-rounds-from-bound-workflow-model-cost

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Eigene Aufgabenrunden und Modellkosten des gebundenen Workflows getrennt budgetieren  
**Who:** Workspace administrator  
**Given:** Isolated managed Linux and signed release with synthetic transformations or deterministic loopback model.  
**When:** Eine echte Aufgabenentscheidung beantworten, den gebundenen Workflow ausführen lassen und Aufgabe und Workflow separat in Usage auswerten.  
**Read back through:** Cockpit and independent signed runtime HTTP and fixture readbacks  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Eigene Aufgabenrunden und Modellkosten des gebundenen Workflows getrennt budgetieren

Harness: [`qa/exploratory/usage-task-budget/journey.mjs`](../../../qa/exploratory/usage-task-budget/journey.mjs)
