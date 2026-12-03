# cli-admin-retarget-paused-outbound-subscription

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Change a paused outbound subscription destination before rollout  
**Who:** Workspace administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Patch the selected subscription’s destination in the native CLI and independently reopen it, its sibling, and delivery history.  
**Read back through:** Native Linux CLI and fresh HTTP readback  
**Status:** automated · suite `cli-admin`

**Then (acceptance criteria):**

1. An administrator changes only the selected outbound subscription destination while it remains suspended and has no deliveries.

Harness: [`qa/exploratory/cli-admin/journey.mjs`](../../../qa/exploratory/cli-admin/journey.mjs)
