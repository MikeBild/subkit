# cli-admin-delegate-workflow-inventory-read

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Delegate inventory workflow read to a reporting coworker  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Create a custom role, add workflow:read, and assign it to the selected member using the native CLI.  
**Read back through:** Native Linux CLI and fresh HTTP readback  
**Status:** automated · suite `cli-admin`

**Then (acceptance criteria):**

1. A custom reporting role grants workflow read, binds the selected member, and lets that member independently read the known inventory workflow.

Harness: [`qa/exploratory/cli-admin/journey.mjs`](../../../qa/exploratory/cli-admin/journey.mjs)
