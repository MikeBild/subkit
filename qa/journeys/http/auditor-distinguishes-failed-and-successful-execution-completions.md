# auditor-distinguishes-failed-and-successful-execution-completions

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Fehlgeschlagene und erfolgreiche Abschlüsse im Audit trennen  
**Who:** Workspace auditor  
**Given:** Signed v12.1.6 Engine on Managed Cloud Linux, synthetic fixtures, independent readback, verified teardown.  
**When:** Select actual failed workflow completions in audit while excluding a successful control and reopen the independent execution outcomes.  
**Read back through:** Published HTTP audit filters and independent HTTP execution detail  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The error audit filter selects the failed completion and excludes the successful control, and independent run details retain both terminal verdicts.

Harness: [`qa/exploratory/audit-export-and-outcomes/journey.mjs`](../../../qa/exploratory/audit-export-and-outcomes/journey.mjs)
