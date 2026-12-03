# operator-stop-engine-with-live-log-tail-open

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Stop the Engine with an active diagnostic follower  
**Who:** Local Engine operator  
**Given:** Managed Cloud Linux, signed Engine and CLI, isolated PostgreSQL and filesystem storage, disposable local launcher and synthetic loopback traffic.  
**When:** Open a CLI log follower, verify it receives a live marker, stop the Engine, relaunch and download the original file.  
**Read back through:** Signed CLI, launcher process and HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The connected follower ends, the Engine exits normally, and the original file survives the restart.

Harness: [`qa/exploratory/operator-live-diagnostics/journey.mjs`](../../../qa/exploratory/operator-live-diagnostics/journey.mjs)
