# intake-binary-review-preserves-original-file

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Binären Beleg prüfen und Originaldatei beim Bearbeiten erhalten  
**Who:** Intake-Mitglied und unabhängiger Prüfer  
**Given:** Signierter Release mit synthetischem PDF und JPEG. Bytes über Files-Inventar gelesen; direktes Öffnen separat unter #517 geprüft.  
**When:** Als separates Mitglied PDF-Titel bearbeiten, neu öffnen und Originalbytes unabhängig aus Files lesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Neuer Titel bleibt gespeichert. Ursprünglicher Titel, Anhangsidentität und Originalbytes bleiben erhalten.

Harness: [`qa/intake-binary/journey.mjs`](../../../qa/intake-binary/journey.mjs)
