# cockpit-branding-preserves-logo-at-byte-size-limit

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Preserve the logo at the 2 MiB file-size boundary  
**Who:** Workspace owner  
**Given:** Managed Cloud, signed Linux Engine in local workspace mode, authenticated HTTP, isolated PostgreSQL and synthetic data.  
**When:** Save a synthetic PNG of exactly 2 MiB in Cockpit and attempt to replace it with an image one byte larger.  
**Read back through:** Cockpit in Chromium and independent member HTTP  
**Status:** automated · suite `launcher-cockpit-branding-byte-limit`

**Then (acceptance criteria):**

1. Branding reference line 24: still PNG files up to 2 MiB and four megapixels are accepted.

Harness: [`qa/exploratory/cockpit-branding-byte-limit/journey.mjs`](../../../qa/exploratory/cockpit-branding-byte-limit/journey.mjs)
