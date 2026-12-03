# operator-recover-startup-from-missing-storage-parent

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Correct a missing storage parent after preflight refusal  
**Who:** Local Engine operator  
**Given:** Managed Cloud Linux with signed Engine and CLI, disposable local-workspace launcher and PostgreSQL, synthetic stock-count bytes and authenticated loopback traffic. Independent Engine output and HTTP controls.  
**When:** Try to start with a nonexistent storage parent, read the diagnostic, restore the original configured root and relaunch.  
**Read back through:** Launcher process, HTTP and signed CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A missing filesystem parent prevents startup with a useful remedy. Correct configuration restores readiness and the same existing file.

Harness: [`qa/exploratory/operator-maintenance/journey.mjs`](../../../qa/exploratory/operator-maintenance/journey.mjs)
