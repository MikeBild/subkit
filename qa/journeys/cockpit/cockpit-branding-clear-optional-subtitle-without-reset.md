# cockpit-branding-clear-optional-subtitle-without-reset

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Clear the optional branding subtitle  
**Who:** Workspace owner  
**Given:** Managed Cloud, signed Linux Engine in local workspace mode, authenticated HTTP, isolated PostgreSQL and synthetic data.  
**When:** Save a subtitle, clear it in the editor and reopen the saved configuration.  
**Read back through:** Cockpit in Chromium and independent member HTTP  
**Status:** automated · suite `launcher-cockpit-branding-optional-fields`

**Then (acceptance criteria):**

1. The subtitle clears while the configured display name and palette remain intact.

Harness: [`qa/exploratory/cockpit-branding-optional-fields/journey.mjs`](../../../qa/exploratory/cockpit-branding-optional-fields/journey.mjs)
