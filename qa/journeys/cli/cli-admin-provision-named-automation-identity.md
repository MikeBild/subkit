# cli-admin-provision-named-automation-identity

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Provision a named automation identity for inventory replenishment  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Run system-accounts create for the new identity, then read the service roster independently.  
**Read back through:** Native Linux CLI and fresh HTTP readback  
**Status:** automated · suite `cli-admin`

**Then (acceptance criteria):**

1. A new system account appears exactly once in the administrator’s service identity roster. The existing automation identity remains unchanged.

Harness: [`qa/exploratory/cli-admin/journey.mjs`](../../../qa/exploratory/cli-admin/journey.mjs)
