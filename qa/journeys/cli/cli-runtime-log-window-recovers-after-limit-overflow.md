# cli-runtime-log-window-recovers-after-limit-overflow

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover a retained runtime log read after an over-limit request  
**Who:** Runtime operator  
**Given:** Signed v12.1.6 Linux CLI and Engine with isolated signed Compose services and synthetic data.  
**When:** Request a diagnostic log window with limit 2001, then repeat at 2000. Compare the controlled log entry through a second administrator.  
**Read back through:** Signed Linux CLI and separate authenticated HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Limit 2001 receives HTTP 400 bad_request and returns no log entries. Limit 2000 returns the controlled retained HTTP log entry, which an independent administrator can read back.

Harness: [`qa/cli/package27/round3.mjs`](../../../qa/cli/package27/round3.mjs)
