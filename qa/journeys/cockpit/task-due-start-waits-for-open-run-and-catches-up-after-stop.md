# task-due-start-waits-for-open-run-and-catches-up-after-stop

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Fälligen Aufgabentermin hinter einem offenen Lauf halten und einmal nachholen  
**Who:** Aufgabeninhaber und Administrator  
**Given:** Managed Cloud with disposable synthetic workspace and actors.  
**When:** Termin per Dauerfreigabe erlauben. Offenen manuellen Lauf bis über die echte UTC-Fälligkeit stehen lassen, stoppen und neue Lauf-ID und ursprüngliche Fälligkeit separat zurücklesen.  
**Read back through:** Cockpit standing permission and schedule views, HTTP start and stop, independent schedule history  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The authorized one-time occurrence stays held while the manual run is waiting. A duplicate manual start is refused with 409 previous_run_active. After stopping the manual run exactly one scheduled run starts, and task schedule history links that run to the original due time.

Harness: [`qa/task-criterion/journey.mjs`](../../../qa/task-criterion/journey.mjs)
