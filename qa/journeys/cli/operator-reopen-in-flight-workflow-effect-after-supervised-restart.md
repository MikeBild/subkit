# operator-reopen-in-flight-workflow-effect-after-supervised-restart

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopen the same workflow effect after a supervised restart accepted during an active step  
**Who:** Engine operator  
**Given:** Managed Cloud Linux. Signed Engine and CLI, isolated PostgreSQL and local workspace, synthetic approved workflow and loopback fixture receiver. The launcher supervised the signed Engine and Chromium reopened its public execution response.  
**When:** Run a control, hold the synthetic target request open, request a supervised restart, release the receiver after the Engine accepts, then reopen the same execution and its result.  
**Read back through:** Public HTTP and signed Linux CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The in-flight execution survives a supervised restart with the same ID and exactly one downstream receipt.

Harness: [`qa/exploratory/operator-restart-active/journey.mjs`](../../../qa/exploratory/operator-restart-active/journey.mjs)
