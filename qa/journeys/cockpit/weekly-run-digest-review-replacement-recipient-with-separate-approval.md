# weekly-run-digest-review-replacement-recipient-with-separate-approval

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Review a new scheduled digest recipient while preserving the original grant’s scope.  
**Who:** Operations reviewer  
**Given:** Signed v12.1.6 on an internal-only network. Local Engine history and two held preparations. The replacement stayed inactive. Gmail delivery and schedule dispatch were outside the test.  
**When:** Edit the scheduled recipient, compare the original authority, then prepare and review a fresh inactive version for the revised recipient.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The existing grant stays scoped to its original address. Held preparation of a fresh inactive version observes the changed address and permits a separately reviewed one-run grant.

Harness: [`qa/exploratory/official-origin-review/weekly-preparation.mjs`](../../../qa/exploratory/official-origin-review/weekly-preparation.mjs)
