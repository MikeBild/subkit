# workspace-preserve-last-admin-until-successor-can-administer

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Hand over workspace administration while keeping People manageable  
**Who:** Current and incoming workspace administrators  
**Given:** Managed Cloud Linux, signed Engine and Linux CLI verified, isolated Compose storage, disposable separately signed-in accounts and Chromium contexts.  
**When:** Try to step down as the only admin, promote an active member, step down and have the successor save and reopen a People edit.  
**Read back through:** Cockpit and public HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The only active admin cannot step down until another active member can administer People.

Harness: [`qa/exploratory/workspace-membership/journey.mjs`](../../../qa/exploratory/workspace-membership/journey.mjs)
