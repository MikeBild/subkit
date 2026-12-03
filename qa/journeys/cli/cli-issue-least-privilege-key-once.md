# cli-issue-least-privilege-key-once

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Issue a read-only inventory key without recoverable plaintext  
**Who:** Workspace administrator  
**Given:** Signatures and Linux binary checksums verified. Isolated signed Engine, Compose storage, synthetic credentials and independent loopback HTTP.  
**When:** Create a workflow:read key, read its saved grants independently, and test both read and write with a separate HTTP caller.  
**Read back through:** Signed Linux CLI and independent HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A named key works for workflow reads and cannot change workflows. The key value is shown only at issuance.

Harness: [`qa/cli/lifecycle/journey.mjs`](../../../qa/cli/lifecycle/journey.mjs)
