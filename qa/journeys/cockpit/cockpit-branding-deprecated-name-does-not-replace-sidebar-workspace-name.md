# cockpit-branding-deprecated-name-does-not-replace-sidebar-workspace-name

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/http/reference/cockpit-branding.en.md:22-26. A legacy display name can be stored through HTTP but cannot replace the Cockpit sidebar workspace name.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium and direct HTTP readback.  
**When:** Operate the Cockpit branding editor and check independent readback.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/cockpit-branding.en.md:22-26. A legacy display name can be stored through HTTP but cannot replace the Cockpit sidebar workspace name.

Harness: [`qa/exploratory/cockpit-branding-controls/journey.mjs`](../../../qa/exploratory/cockpit-branding-controls/journey.mjs)
