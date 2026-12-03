# cockpit-branding-subtitle-field-stops-at-160

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** apps/cockpit/src/features/settings/ui/branding-form.tsx:52-68  
**Who:** Workspace administrator  
**Given:** Synthetic workspace in Chromium and direct HTTP readback.  
**When:** Operate the Cockpit branding editor and check independent readback.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. apps/cockpit/src/features/settings/ui/branding-form.tsx:52-68; apps/engine/src/http/reference/cockpit-branding.en.md:14-20. Typing beyond the subtitle limit saves exactly the first 160 characters.

Harness: [`qa/exploratory/cockpit-branding-controls/journey.mjs`](../../../qa/exploratory/cockpit-branding-controls/journey.mjs)
