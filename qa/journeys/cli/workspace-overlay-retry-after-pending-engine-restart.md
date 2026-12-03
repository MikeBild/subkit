# workspace-overlay-retry-after-pending-engine-restart

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Retry a workspace overlay after a pending engine restart  
**Who:** Workspace administrator  
**Given:** Managed Cloud signed Linux Engine, disposable Compose project and synthetic accounts.  
**When:** Wait while a restart-required engine revision blocks a workspace overlay, then retry after a real restart and verify the formerly refused write did not apply on its own.  
**Read back through:** HTTP, isolated Engine restart and signed Linux CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. When the engine operator has saved a restart-required revision, a scoped overlay write returns HTTP 409 operator_change_pending without effect. After an actual restart the overlay remains unchanged until an explicit retry succeeds.

Harness: [`qa/exploratory/settings-round4/journey.mjs`](../../../qa/exploratory/settings-round4/journey.mjs)
