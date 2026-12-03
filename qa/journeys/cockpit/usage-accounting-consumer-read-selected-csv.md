# usage-accounting-consumer-read-selected-csv

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Gefilterten Verbrauch als unabhängiger CSV-Verbraucher lesen  
**Who:** Nutzungsprüfer  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** CSV laden, unabhängig dekodieren und Zeitfenster sowie fehlende Preise prüfen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `finance-operating`

**Then (acceptance criteria):**

1. Nur die zwei Aufrufe im gewählten Fenster erscheinen. Kosten für das unbepreiste Modell bleiben leer.

Harness: [`qa/finance/operating/journey.mjs`](../../../qa/finance/operating/journey.mjs)
