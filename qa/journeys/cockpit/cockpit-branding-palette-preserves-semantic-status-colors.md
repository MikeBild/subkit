# cockpit-branding-palette-preserves-semantic-status-colors

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Change the Cockpit palette while preserving success and error colors  
**Who:** Workspace owner  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Select teal in the branding editor, save and reopen the Cockpit.  
**Read back through:** Cockpit in Chromium and independent member HTTP  
**Status:** automated · suite `launcher-cockpit-branding-render`

**Then (acceptance criteria):**

1. Branding reference line 24: the palette leaves status colors such as success and error unchanged.

Harness: [`qa/exploratory/cockpit-branding-render/journey.mjs`](../../../qa/exploratory/cockpit-branding-render/journey.mjs)
