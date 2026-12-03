# task-note-only-edits-do-not-reset-no-progress-stall

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Zwei Änderungen ausschließlich an Plannotizen als ausbleibenden Fortschritt behandeln  
**Who:** Aufgabeninhaber und Administrator  
**Given:** Managed Cloud with disposable synthetic workspace and actors.  
**When:** Einen Aufgabenlauf zweimal echte Plannotizen ändern lassen, Öffnung und Ergebnis prüfen und gegen einen Lauf mit tatsächlich abgegebener Prüfung vergleichen.  
**Read back through:** Cockpit owner view, synthetic provider through normal playbook tools, independent HTTP run and conversation readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Two actual notes-only rounds leave the same run waiting with no_progress. No work step or result is completed by these edits. A similar task with a real result reaches result_ready.

Harness: [`qa/task-criterion/journey.mjs`](../../../qa/task-criterion/journey.mjs)
