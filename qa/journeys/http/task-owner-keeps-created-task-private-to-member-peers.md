# task-owner-keeps-created-task-private-to-member-peers

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Private Aufgabe unabhängig vom Ansichtsweg schützen  
**Who:** Aufgabeninhaber und Administrator  
**Given:** Managed Cloud with disposable synthetic workspace and actors.  
**When:** Aufgabe als Mitglied erstellen und mit drei Rollen erneut lesen.  
**Read back through:** Signed Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The owner and admin reopen the private task. Another member can reopen their own task but cannot list or fetch the private task.

Harness: [`qa/task-ownership/journey.mjs`](../../../qa/task-ownership/journey.mjs)
