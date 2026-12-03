# asana-collaborator-updates-comments-and-completes

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Übergebene Aufgabe kommentieren und abschließen  
**Who:** Integrationsbetreiber  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Als getrenntes Mitglied Notizen, Kommentar und Abschluss mit beschränkten Aufrufen speichern und erneut öffnen.  
**Read back through:** Cockpit und unabhängige HTTP-Rücklesung  
**Status:** automated · suite `asana-recipes`

**Then (acceptance criteria):**

1. Aufgaben-ID und Zuständigkeit bleiben stabil. Genau ein Kommentar stammt von der gewählten Person.

Harness: [`qa/exploratory/recipes-asana/journey.mjs`](../../../qa/exploratory/recipes-asana/journey.mjs)
