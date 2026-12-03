# confidential-run-retains-safe-auth-diagnosis

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Vertraulichen Anmeldefehler diagnostizieren ohne Antwortdetails offenzulegen  
**Who:** Workflow-Operator  
**Given:** Synthetische HTTP-401-Antworten eines kontrollierten lokalen Empfängers. Standardlauf und manuelle Reparatur dienen als Vergleich und Kontrolle.  
**When:** Standardlauf und vertraulichen Lauf scheitern lassen und Cockpit, HTTP und CLI erneut lesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Die Diagnose behält die Fehlerklasse und sichere Abhilfe für HTTP und CLI, während vertrauliche Antwortdetails verborgen bleiben.

Harness: [`qa/exploratory/confidential-failure-recovery/journey.mjs`](../../../qa/exploratory/confidential-failure-recovery/journey.mjs)
