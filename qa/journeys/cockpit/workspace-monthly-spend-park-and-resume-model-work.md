# workspace-monthly-spend-park-and-resume-model-work

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Modellarbeit bei Workspace-Monatsgrenze parken und automatisch fortsetzen  
**Who:** Workspace-Administrator und Mitglied  
**Given:** Synthetische Nutzung im aktuellen UTC-Monat. Kein realer Geldbetrag; Monatswechsel, Tasks und Chat außerhalb der Messung.  
**When:** Monatslimit erreichen, normale Modellarbeit starten, Nebenwirkungen kontrollieren und Limit in frischer Admin-Sitzung anheben.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `monthly-spend`

**Then (acceptance criteria):**

1. Modellarbeit wartet ohne zusätzlichen Modellaufruf oder Abschlusswirkung. Anheben setzt genau denselben Lauf einmal fort.

Harness: [`qa/exploratory/monthly-spend/journey.mjs`](../../../qa/exploratory/monthly-spend/journey.mjs)
