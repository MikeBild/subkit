# cli-expiring-key-recover-scheduled-caller

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Recover a reporting caller after automatic API-key expiry  
**Who:** Reporting operator  
**Given:** Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.  
**When:** Run with a time-limited key before and after its real expiration, read authentication independently, and retry with a fresh key.  
**Read back through:** Signed Linux CLI and independent HTTP  
**Status:** automated · suite `cli-workflow-boundaries`

**Then (acceptance criteria):**

1. A working credential expires automatically, the CLI identifies an authentication failure and a fresh credential restores access.

Harness: [`qa/cli/workflow-operations/boundaries.mjs`](../../../qa/cli/workflow-operations/boundaries.mjs)
