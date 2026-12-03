# handoff-open-two-local-times-for-one-instant

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Regionale Übergabezeiten separat öffnen und denselben Zeitpunkt bestätigen  
**Who:** Regional handoff coordinators  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Freigegebene Release-Version ausführen und gespeichertes Ergebnis im unabhängigen Lesekonto prüfen.  
**Read back through:** Release-Workflow, Cockpit-Freigabe und getrennte HTTP-Lesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Zwei Empfänger lesen korrekte lokale Daten und Offsets, die auf denselben Zeitpunkt zurückführen.

Harness: [`qa/business-data/additional-goals.mjs`](../../../qa/business-data/additional-goals.mjs)
