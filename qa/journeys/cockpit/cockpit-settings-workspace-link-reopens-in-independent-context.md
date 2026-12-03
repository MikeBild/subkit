# cockpit-settings-workspace-link-reopens-in-independent-context

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopen a saved Workspace settings link in a separate browser context and see the same saved workspace name.  
**Who:** Documentation reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Reopen a saved Workspace settings link in a separate browser context and see the same saved workspace name.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-settings-navigation-b`

**Then (acceptance criteria):**

1. A copied workspace-area link reopens that panel and shows the same saved name as the session bootstrap.

Harness: [`qa/exploratory/cockpit-settings-navigation-b/journey.mjs`](../../../qa/exploratory/cockpit-settings-navigation-b/journey.mjs)
