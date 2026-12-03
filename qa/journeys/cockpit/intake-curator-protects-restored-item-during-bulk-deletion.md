# intake-curator-protects-restored-item-during-bulk-deletion

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep an item restored during a pending bulk deletion  
**Who:** Intake curator  
**Given:** Managed Cloud Linux; signed Engine and CLI, synthetic isolated workspace, Cockpit when applicable, built-in mock, and independent readback.  
**When:** Select two discarded entries for bulk deletion, restore one from another account while confirmation is open, then reopen the affected entries independently.  
**Read back through:** Cockpit and Intake HTTP API  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. In Cockpit confirm deletion of two discarded items after a second contributor restores one. Only the still-discarded entry disappears. The restored entry retains its original and the unselected discarded entry survives.

Harness: [`qa/knowledge-intake/journey.mjs`](../../../qa/knowledge-intake/journey.mjs)
