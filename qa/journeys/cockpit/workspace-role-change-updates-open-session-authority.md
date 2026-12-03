# workspace-role-change-updates-open-session-authority

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Change People permissions for an already signed-in member  
**Who:** Workspace administrator and promoted member  
**Given:** Managed Cloud Linux, signed Engine and Linux CLI verified, isolated Compose storage, disposable separately signed-in accounts and Chromium contexts.  
**When:** Promote a member to admin and demote the same person while their original Cockpit session remains open. Try editing the same colleague throughout.  
**Read back through:** Cockpit and public HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Promotion permits an existing Cockpit session to edit People; demotion denies a second edit without undoing the first.

Harness: [`qa/exploratory/workspace-membership/journey.mjs`](../../../qa/exploratory/workspace-membership/journey.mjs)
