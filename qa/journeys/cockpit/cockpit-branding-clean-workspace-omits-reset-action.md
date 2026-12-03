# cockpit-branding-clean-workspace-omits-reset-action

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/engine/src/http/reference/cockpit-branding.en.md:16-20  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium and direct HTTP readback.  
**When:** Operate the Cockpit branding editor and check independent readback.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/cockpit-branding.en.md:16-20; apps/cockpit/src/features/settings/ui/branding.tsx:182-197. The reset action is absent before customization and becomes available for a branding draft.

Harness: [`qa/exploratory/cockpit-branding-controls/journey.mjs`](../../../qa/exploratory/cockpit-branding-controls/journey.mjs)
