# auditor-scopes-mixed-resource-category-to-selected-types

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Audit-Einträge aus zwei Ressourcentypen gemeinsam auswählen  
**Who:** Workspace auditor  
**Given:** Signed v12.1.6 Engine on Managed Cloud Linux, synthetic fixtures, independent readback, verified teardown.  
**When:** Collect audit records for two selected resource types together, excluding a third recorded type under the same person and time window.  
**Read back through:** Published HTTP audit list and independent entry detail  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A multi-type audit query returns the union of task and API key changes, excluding the control user record written by the same actor.

Harness: [`qa/exploratory/audit-filter-contract/journey.mjs`](../../../qa/exploratory/audit-filter-contract/journey.mjs)
