# task-owner-changes-result-language-on-existing-task-with-history-preserved

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Sprache der neuen Aufgabenrevision ändern und altes Ergebnis erhalten  
**Who:** Aufgabeninhaber und Administrator  
**Given:** Managed Cloud with disposable synthetic workspace and actors.  
**When:** Eine englische Aufgabe ausführen. Dieselbe Aufgabe mit deutschem Kriterium und de-DE speichern. Beide Läufe separat lesen.  
**Read back through:** Signed Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. After an English task is saved in German, its new result is written in German. The old run and English result stay readable under their original IDs.

Harness: [`qa/task-personas/journeys.mjs`](../../../qa/task-personas/journeys.mjs)
