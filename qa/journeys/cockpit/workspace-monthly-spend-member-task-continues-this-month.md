# workspace-monthly-spend-member-task-continues-this-month

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Wartende Mitgliedsaufgabe für diesen Monat automatisch fortsetzen  
**Who:** Mitglied und Workspace-Administrator  
**Given:** Signierte Engine und Cockpit, synthetisches Modell und Kosten. Monatswechsel und echte Benachrichtigungszustellung nicht geprüft.  
**When:** Mitglied startet Aufgabe bei erreichtem Monatslimit. Administrator wählt im Cockpit die befristete Freigabe.  
**Read back through:** Cockpit, unabhängige HTTP-Rücklesung, Audit und Loopback-Empfänger  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Der wartende Task-Run setzt automatisch fort. Der Ausschluss vom Limit gilt für den laufenden Monat.

Harness: [`qa/exploratory/monthly-spend/documented.mjs`](../../../qa/exploratory/monthly-spend/documented.mjs)
