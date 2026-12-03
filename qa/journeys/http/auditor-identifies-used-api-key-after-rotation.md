# auditor-identifies-used-api-key-after-rotation

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Verwendeten API-Schlüssel nach der Rotation im Audit zuordnen  
**Who:** Workspace auditor  
**Given:** Signed v12.1.6 Engine on Managed Cloud Linux, synthetic fixtures, independent readback, verified teardown.  
**When:** Use a replacement key for the same person, revoke the original, and independently distinguish the existing events by the verified key that performed each action.  
**Read back through:** Published HTTP audit list and independent entry detail  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. After rotation, filters by the original and replacement key distinguish the two events and entry details identify the verified key and same user.

Harness: [`qa/exploratory/audit-filter-contract/journey.mjs`](../../../qa/exploratory/audit-filter-contract/journey.mjs)
