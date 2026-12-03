# operator-maintenance-stop-finishes-gracefully-and-reopens-result

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Stop the Engine gracefully and reopen the original file  
**Who:** Local Engine operator  
**Given:** Managed Cloud Linux with signed Engine and CLI, disposable local-workspace launcher and PostgreSQL, synthetic stock-count bytes and authenticated loopback traffic. Independent Engine output and HTTP controls.  
**When:** Send SIGTERM to the released Engine, wait for its own exit, start it again and download the same file.  
**Read back through:** Launcher process and signed CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. SIGTERM gives a normal shutdown exit and the original uploaded file can be reopened after the next healthy start.

Harness: [`qa/exploratory/operator-maintenance/journey.mjs`](../../../qa/exploratory/operator-maintenance/journey.mjs)
