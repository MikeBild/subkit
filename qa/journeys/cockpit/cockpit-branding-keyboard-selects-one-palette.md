# cockpit-branding-keyboard-selects-one-palette

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/cockpit/src/features/settings/ui/branding-form.tsx:96-122  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium and direct HTTP readback.  
**When:** Operate the Cockpit branding editor and check independent readback.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. apps/cockpit/src/features/settings/ui/branding-form.tsx:96-122; apps/engine/src/http/reference/cockpit-branding.en.md:16-20. A keyboard selection applies one and only one reviewed palette to the preview.

Harness: [`qa/exploratory/cockpit-branding-controls/journey.mjs`](../../../qa/exploratory/cockpit-branding-controls/journey.mjs)
