# appointment-select-later-dst-fold

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Doppelte lokale Terminzeit eindeutig auflösen  
**Who:** Finanzprüfer und Terminoperator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** New York 01:30 beim Herbstwechsel zunächst ohne Auswahl eingeben, dann die spätere Instanz bestätigen und Empfängeransicht prüfen.  
**Read back through:** Freigegebener Workflow und unabhängige Ergebnis-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Mehrdeutige Zeit erzeugt ohne Auswahl kein Ergebnis. Die spätere Instanz bleibt bei 01:30 mit UTC−05:00 und wird korrekt für Phoenix ausgegeben.

Harness: [`qa/business-data/journeys.mjs`](../../../qa/business-data/journeys.mjs)
