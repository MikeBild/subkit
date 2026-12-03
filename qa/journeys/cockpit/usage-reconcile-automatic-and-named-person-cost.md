# usage-reconcile-automatic-and-named-person-cost

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reconcile automatic and named person costs  
**Who:** Workspace Usage operator  
**Given:** Isolated managed Linux, synthetic persisted ledger, signed release assets.  
**When:** Open the Person breakdown with synthetic named and automatic usage.  
**Read back through:** Cockpit and independent HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Person includes the cost of the named administrator and the automatic remainder. Both sum to the visible cost total.

Harness: [`qa/usage-controls/journey.mjs`](../../../qa/usage-controls/journey.mjs)
