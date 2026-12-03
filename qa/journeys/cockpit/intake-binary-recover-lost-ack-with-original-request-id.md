# intake-binary-recover-lost-ack-with-original-request-id

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Binäre Aufnahme nach verlorener Quittung ohne Duplikat wiederholen  
**Who:** Intake-Mitglied und unabhängiger Prüfer  
**Given:** Signierter Release mit synthetischem PDF und JPEG. Bytes über Files-Inventar gelesen; direktes Öffnen separat unter #517 geprüft.  
**When:** Erste erfolgreiche Antwort verwerfen, dieselbe client_request_id zweimal senden und eine neue ID als Kontrolle lesen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Wiederholung erhält ursprüngliches Intake-Element und Originaldatei. Nur neue Operation darf Bestände und Audit erhöhen.

Harness: [`qa/intake-binary/journey.mjs`](../../../qa/intake-binary/journey.mjs)
