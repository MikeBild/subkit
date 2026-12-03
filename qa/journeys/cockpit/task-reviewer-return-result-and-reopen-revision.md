# task-reviewer-return-result-and-reopen-revision

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Aufgabenergebnis zur Nacharbeit zurückgeben und neue Version vergleichen  
**Who:** Mitglied und separater Human-Reviewer  
**Given:** Deterministischer Offline-Anbieter, keine gebundene externe Aktion. Ablauf durch Zeitlimit und Freigabe/Ablehnung eines zurückgehaltenen Schreibvorgangs wurden nicht geprüft.  
**When:** Separater Reviewer wählt Needs more work, öffnet später in frischer Sitzung und vergleicht Gespräch und Audit.  
**Read back through:** Signierter Cockpit-Release und öffentliche HTTP-Lesung  
**Status:** automated · suite `task-personas`

**Then (acceptance criteria):**

1. Dieselbe Ausführung arbeitet weiter, liefert ein geändertes Ergebnis, behält das ursprüngliche Ergebnis und schreibt die menschliche Entscheidung ins Audit.

Harness: [`qa/task-personas/journeys.mjs`](../../../qa/task-personas/journeys.mjs)
