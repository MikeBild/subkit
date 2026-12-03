# task-run-conversation-access-ends-after-admin-demotion

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Zugriff auf Aufgabenunterhaltung nach Verlust der Adminrolle beenden  
**Who:** Aufgabeninhaber und Administrator  
**Given:** Managed Cloud with disposable synthetic workspace and actors.  
**When:** Aufgabenlauf im selben Browser nach Admin-Herabstufung lesen und Schreibversuch senden. Unabhängig aus der Inhabersitzung zurücklesen.  
**Read back through:** Signed Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An administrator can read a member’s task run. When the same signed-in session becomes a member, reading returns the missing-conversation 404 reason and writing returns 403 task_run_write_forbidden. The owner still reads the conversation without the declined message.

Harness: [`qa/task-criterion/journey.mjs`](../../../qa/task-criterion/journey.mjs)
