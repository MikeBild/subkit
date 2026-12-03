# task-enduser-cannot-create-until-member-role

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Nach Rollenwechsel erstmals eine Aufgabe anlegen  
**Who:** Aufgabeninhaber und Administrator  
**Given:** Managed Cloud with disposable synthetic workspace and actors.  
**When:** Als Enduser anlegen, als Admin zum Mitglied ändern und die Anlage mit einem neuen Zugang wiederholen.  
**Read back through:** Signed Engine HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The built-in enduser cannot create a task. As a member the same person can create it, and an administrator independently reads the same persisted definition.

Harness: [`qa/task-ownership/journey.mjs`](../../../qa/task-ownership/journey.mjs)
