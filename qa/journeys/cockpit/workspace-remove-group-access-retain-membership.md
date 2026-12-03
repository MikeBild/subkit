# workspace-remove-group-access-retain-membership

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Withdraw a selected group membership while preserving workspace access  
**Who:** Workspace administrator and two group members  
**Given:** Managed Cloud Linux, signed Engine and Linux CLI verified, isolated Compose storage, disposable separately signed-in accounts and Chromium contexts.  
**When:** Give a group read access to one connector, remove one person from the group and retry from both people’s browser sessions.  
**Read back through:** Cockpit and public HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Removing one group membership withdraws its connector access and preserves workspace sign-in and the other group member’s access.

Harness: [`qa/exploratory/workspace-membership/journey.mjs`](../../../qa/exploratory/workspace-membership/journey.mjs)
