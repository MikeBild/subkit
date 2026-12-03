# chat-member-finds-task-run-only-via-task

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Die Laufunterhaltung zur Aufgabe öffnen und aus dem normalen Chatverlauf heraushalten  
**Who:** Workspace member  
**Given:** Signed v12.1.6 Engine in Managed Cloud, synthetic workspace and independent HTTP credential.  
**When:** Die Laufunterhaltung zur Aufgabe öffnen und aus dem normalen Chatverlauf heraushalten  
**Read back through:** Cockpit Chat and Tasks, HTTP task and conversation readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The owner's normal Cockpit chat list includes the ordinary control conversation and excludes the task run conversation. The Runs tab still opens that exact task run conversation.

Harness: [`qa/chat-package23/r3.mjs`](../../../qa/chat-package23/r3.mjs)
