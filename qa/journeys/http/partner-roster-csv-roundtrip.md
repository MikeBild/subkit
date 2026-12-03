# partner-roster-csv-roundtrip

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Partnerliste mit mehrzeiliger Notiz verarbeiten  
**Who:** Fachoperator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Versionierten Workflow speichern, im Browser freigeben, mit festem Fachinput ausführen und Ergebnis/Schritt per ID neu lesen.  
**Read back through:** Release-Engine und öffentliche HTTP-Lesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Name Ada und beide Notizzeilen bleiben lesbar; der Testwert wird formelsicher serialisiert.

Harness: [`qa/business-data/journeys.mjs`](../../../qa/business-data/journeys.mjs)
