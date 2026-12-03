# cockpit-branding-palette-save-preserves-subtitle

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/http/reference/cockpit-branding.en.md:16-20,34-38. Saving a palette-only change retains the workspace subtitle after reload.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium and direct HTTP readback.  
**When:** Operate the Cockpit branding editor and check independent readback.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/cockpit-branding.en.md:16-20,34-38. Saving a palette-only change retains the workspace subtitle after reload.

Harness: [`qa/exploratory/cockpit-branding-controls/journey.mjs`](../../../qa/exploratory/cockpit-branding-controls/journey.mjs)
