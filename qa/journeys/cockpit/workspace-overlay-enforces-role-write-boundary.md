# workspace-overlay-enforces-role-write-boundary

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Save a workspace overlay only as a role with settings write permission  
**Who:** Workspace administrator, member and restricted end user  
**Given:** Managed Cloud Linux, signed Engine and Linux CLI verified, isolated Compose storage, disposable separately signed-in accounts and Chromium contexts.  
**When:** Save a tenant theme as admin and member, attempt to overwrite it as an end user, then read the saved tenant value and engine default as admin.  
**Read back through:** Cockpit and public HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A workspace role with settings:write can save a workspace-only value; a role without that permission cannot overwrite it.

Harness: [`qa/exploratory/workspace-membership/journey.mjs`](../../../qa/exploratory/workspace-membership/journey.mjs)
