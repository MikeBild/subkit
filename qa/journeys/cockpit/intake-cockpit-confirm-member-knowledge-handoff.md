# intake-cockpit-confirm-member-knowledge-handoff

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Inbox-Vorschlag bestätigen und Wissen an Mitglied übergeben  
**Who:** Mitglied und Kurator  
**Given:** HTTP-Erfassung und echte Cockpit-Bestätigung. Keine Browser-Clipper-Extraktion oder Chat-Generierung.  
**When:** Cockpit-Dialog zuerst abbrechen, dann bestätigen. Mitglied liest Quelle, Dokument und Suchtreffer.  
**Read back through:** Cockpit und HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Vor persönlicher Bestätigung bleibt die Quelle unveröffentlicht. Danach sieht das Mitglied genau den freigegebenen Inhalt.

Harness: [`qa/exploratory/clipper/journey.mjs`](../../../qa/exploratory/clipper/journey.mjs)
