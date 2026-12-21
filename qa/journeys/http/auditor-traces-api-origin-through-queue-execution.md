# auditor-traces-api-origin-through-queue-execution

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Trace the API origin of a run the queue executed  
**Who:** Workspace auditor  
**Given:** Signed v12.1.6 Engine on Managed Cloud Linux, synthetic fixtures, independent readback, verified teardown.  
**When:** Reopen a queued API run, distinguishing the verified initiating API source from the immediate queue worker in the terminal audit event and excluding a synchronous control.  
**Read back through:** Published HTTP audit list and independent entry detail  
**Status:** automated · suite `launcher-qa14483-http-audit`

**Then (acceptance criteria):**

1. The asynchronous API run retains API origin and records queue as its immediate terminal execution source. The synchronous control has API as its immediate source.

Harness: [`qa/http-audit/qa14483/cases.mjs`](../../../qa/http-audit/qa14483/cases.mjs)
