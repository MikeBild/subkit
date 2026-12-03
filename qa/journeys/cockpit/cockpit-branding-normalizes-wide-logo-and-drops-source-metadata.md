# cockpit-branding-normalizes-wide-logo-and-drops-source-metadata

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Normalize a wide workspace logo and remove source metadata  
**Who:** Workspace owner  
**Given:** Managed Cloud, signed Linux Engine in local workspace mode, Chromium Cockpit, isolated PostgreSQL and synthetic data.  
**When:** Upload a tagged 1024 × 256 PNG in Cockpit branding settings and save it.  
**Read back through:** Cockpit in Chromium and independent member HTTP  
**Status:** automated · suite `launcher-cockpit-branding-render`

**Then (acceptance criteria):**

1. Branding reference line 24: store a still PNG of at most 512 pixels per edge and discard source metadata.

Harness: [`qa/exploratory/cockpit-branding-render/journey.mjs`](../../../qa/exploratory/cockpit-branding-render/journey.mjs)
