# operator-preserves-live-replicas-when-self-restart-is-refused

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Preserve both live replicas and the pending change when self-restart is refused  
**Who:** Self-host operator of two Engine replicas  
**Given:** Managed Cloud, two v12.1.6 Engines pinned to the resolved OCI digest, shared disposable PostgreSQL and object store, two distinct administrator identities.  
**When:** Stage a restart-required settings change with restart supervision enabled. Request self-restart while two replicas are ready. Reopen settings and boot status through both listeners as a second operator.  
**Read back through:** Public settings and restart HTTP API  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. With a supervised revision pending and two live Engines, requesting restart returns HTTP 409 multiple_replicas. Both boot IDs and the pending revision remain intact.

Harness: [`qa/exploratory/operator-replica-restart-guard/journey.mjs`](../../../qa/exploratory/operator-replica-restart-guard/journey.mjs)
