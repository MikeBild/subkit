# auditor-finds-renamed-task-by-historical-unicode-name

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Audit-Einträge einer umbenannten Aufgabe über den früheren Namen wiederfinden  
**Who:** Workspace auditor  
**Given:** Signed v12.1.6 Engine, separate synthetic administrators, isolated PostgreSQL and object storage, verified teardown.  
**When:** Rename a synthetic task and search the audit records as a separate administrator.  
**Read back through:** Published HTTP audit search and entry detail  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Die Suche nach dem aufgezeichneten früheren Namen mit Unicode, Prozentzeichen und Unterstrich findet weiterhin genau dieselbe Aufgabe.

Harness: [`qa/exploratory/audit-historical-task-name/journey.mjs`](../../../qa/exploratory/audit-historical-task-name/journey.mjs)
