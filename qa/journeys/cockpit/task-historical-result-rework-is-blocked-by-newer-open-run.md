# task-historical-result-rework-is-blocked-by-newer-open-run

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Älteres Ergebnis während eines neueren offenen Aufgabenlaufs vor Nacharbeit schützen  
**Who:** Aufgabeninhaber und Administrator  
**Given:** Managed Cloud with disposable synthetic workspace and actors.  
**When:** Dasselbe ältere Ergebnis über Browser-HTTP zur Nacharbeit senden, während der neue Lauf arbeitet. Unabhängig wieder lesen, den neuen Lauf stoppen und dieselbe Nacharbeit erneut anfordern.  
**Read back through:** Human browser-session HTTP, Cockpit Runs view, independently authenticated Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A newer open run blocks sending the older result for more work with 409 task_run_reopen_blocked. The older result and both run IDs remain unchanged. After the newer run stops, the human can send that same older result for more work.

Harness: [`qa/task-criterion/journey.mjs`](../../../qa/task-criterion/journey.mjs)
