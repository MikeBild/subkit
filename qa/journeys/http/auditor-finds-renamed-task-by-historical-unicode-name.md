# auditor-finds-renamed-task-by-historical-unicode-name

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find the audit entries of a renamed task by its former name  
**Who:** Workspace auditor  
**Given:** Signed v12.1.6 Engine, separate synthetic administrators, isolated PostgreSQL and object storage, verified teardown.  
**When:** Rename a synthetic task and search the audit records as a separate administrator.  
**Read back through:** Published HTTP audit search and entry detail  
**Status:** automated · suite `launcher-qa14474-http-audit`

**Then (acceptance criteria):**

1. A search for the recorded former name, containing Unicode, a percent sign and an underscore, still finds exactly the same task.

Harness: [`qa/http-audit/qa14474/cases.mjs`](../../../qa/http-audit/qa14474/cases.mjs)
