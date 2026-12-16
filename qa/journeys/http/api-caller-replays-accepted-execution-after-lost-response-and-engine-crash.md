# api-caller-replays-accepted-execution-after-lost-response-and-engine-crash

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover an accepted execution after a lost response and an Engine crash  
**Who:** Public API caller recovering an uncertain write  
**Given:** Managed Cloud, signed Linux Engine, synthetic approved workflow, independent operator readback, intentional response loss in a local fixture and Engine process crash after the accepted execution has settled.  
**When:** Lose the response after the Engine accepts an approved write, let the independent receiver record the outcome, kill and restart the Engine, then retry using the same Idempotency-Key and reopen the execution.  
**Read back through:** Public execution HTTP API, independent synthetic HTTP receiver, Engine process and boot status  
**Status:** automated · suite `http-operator-replay-after-crash`

**Then (acceptance criteria):**

1. After an accepted execution loses its response and the Engine crashes, sending the same Idempotency-Key to the recovered Engine returns the original ID and does not start a second execution or dispatch.

Harness: [`qa/exploratory/operator-replay-after-crash/journey.mjs`](../../../qa/exploratory/operator-replay-after-crash/journey.mjs)
