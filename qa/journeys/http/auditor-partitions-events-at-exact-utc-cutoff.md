# auditor-partitions-events-at-exact-utc-cutoff

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Audit-Fenster am exakten UTC-Zeitpunkt teilen  
**Who:** Workspace auditor  
**Given:** Signed v12.1.6 Engine on Managed Cloud Linux, synthetic fixtures, independent readback, verified teardown.  
**When:** Split a persisted audit window at the exact event timestamp and assign the boundary entry to the later window exactly once.  
**Read back through:** Published HTTP audit list and independent entry detail  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. An audit row at the exposed timestamp is excluded by ts_to at that exact UTC instant and appears only in the following window.

Harness: [`qa/exploratory/audit-filter-contract/journey.mjs`](../../../qa/exploratory/audit-filter-contract/journey.mjs)
