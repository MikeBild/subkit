# http-async-reconnect-retrieve-two-terminal-dispatch-results

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Retrieve two asynchronous dispatch results separately after a process change  
**Who:** Asynchronous HTTP dispatch client  
**Given:** Signed local HTTP API with a bounded client and a synthetic transform. No writes to external systems.  
**When:** Store two 202 receipts, end the process, and in a new process poll by the stored IDs until completion.  
**Read back through:** Release HTTP API and separate client processes  
**Status:** automated · suite `launcher-qa14518-http`

**Then (acceptance criteria):**

1. HTTP 202 returns distinct IDs. After reconnecting, the correct two completed results can be retrieved, and a replay does not create a third run.

Harness: [`qa/http-journeys/qa14518/cases.mjs`](../../../qa/http-journeys/qa14518/cases.mjs)
