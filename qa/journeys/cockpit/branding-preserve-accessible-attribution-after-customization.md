# branding-preserve-accessible-attribution-after-customization

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Retain accessible SubKit attribution after customization  
**Who:** Workspace branding administrator  
**Given:** Managed Cloud, signed Engine, isolated Compose project and synthetic workspace.  
**When:** Save a custom subtitle and palette, read persisted branding, then open a new browser session and inspect the accessibility tree.  
**Read back through:** HTTP save and readback, fresh signed-in Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A fresh signed-in Cockpit session exposes the powered by SubKit credit in its accessibility tree while custom branding is active.

Harness: [`qa/exploratory/settings-preview/journey.mjs`](../../../qa/exploratory/settings-preview/journey.mjs)
