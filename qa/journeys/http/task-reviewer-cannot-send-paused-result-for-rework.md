# task-reviewer-cannot-send-paused-result-for-rework

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Vorhandenes Ergebnis einer pausierten Aufgabe vor Nacharbeit schützen  
**Who:** Aufgabeninhaber und Administrator  
**Given:** Managed Cloud with disposable synthetic workspace and actors.  
**When:** Aufgabe nach prüfbarem Ergebnis pausieren. Als im Browser angemeldeter Admin Nacharbeit versuchen und den Lauf aus dem Inhaberkonto erneut lesen.  
**Read back through:** Signed Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. While the task is paused, browser-authenticated rework is refused and the owner still reads the original reviewable run, transcript, and run count.

Harness: [`qa/task-ownership/journey.mjs`](../../../qa/task-ownership/journey.mjs)
