# task-standing-permission-rejects-api-key-without-releasing-due-start

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Dauerfreigabe gegen API-Key absichern und fälligen Aufgabenlauf aus dem Cockpit freigeben  
**Who:** Aufgabeninhaber und Administrator  
**Given:** Managed Cloud with disposable synthetic workspace and actors.  
**When:** Gültigen Freigabeantrag derselben Person per API-Key senden, echte Fälligkeit abwarten, Bestand separat prüfen und denselben Antrag über das Cockpit bestätigen.  
**Read back through:** Cockpit owner approval, same owner API key, independent admin schedule and task-run HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A valid standing-permission request from the task owner API key is refused with 403 human_session_required. The actual due occurrence waits with grant_required and no run. The same owner allows it in Cockpit, then exactly one run is linked to the original due time.

Harness: [`qa/task-criterion/journey.mjs`](../../../qa/task-criterion/journey.mjs)
