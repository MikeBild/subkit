# auditor-traces-api-origin-through-queue-execution

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** API-Ursprung eines durch die Queue ausgeführten Laufs nachvollziehen  
**Who:** Workspace auditor  
**Given:** Signed v12.1.6 Engine on Managed Cloud Linux, synthetic fixtures, independent readback, verified teardown.  
**When:** Reopen a queued API run, distinguishing the verified initiating API source from the immediate queue worker in the terminal audit event and excluding a synchronous control.  
**Read back through:** Published HTTP audit list and independent entry detail  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The asynchronous API run retains API origin and records queue as its immediate terminal execution source. The synchronous control has API as its immediate source.

Harness: [`qa/exploratory/audit-export-and-outcomes/journey.mjs`](../../../qa/exploratory/audit-export-and-outcomes/journey.mjs)
