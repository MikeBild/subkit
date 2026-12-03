# cockpit-branding-refuses-animated-webp-and-keeps-still-logo

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reject an animated WebP and keep the published still logo  
**Who:** Workspace owner  
**Given:** Managed Cloud, signed Linux Engine in local workspace mode, authenticated HTTP, isolated PostgreSQL and synthetic data.  
**When:** Save a still WebP through the Cockpit and attempt to replace it with a two-frame WebP.  
**Read back through:** Cockpit in Chromium and independent member HTTP  
**Status:** automated · suite `launcher-cockpit-branding-optional-fields`

**Then (acceptance criteria):**

1. Branding reference line 24: still WebP is supported and animation is refused.

Harness: [`qa/exploratory/cockpit-branding-optional-fields/journey.mjs`](../../../qa/exploratory/cockpit-branding-optional-fields/journey.mjs)
