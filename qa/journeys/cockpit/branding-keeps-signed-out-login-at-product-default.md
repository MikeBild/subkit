# branding-keeps-signed-out-login-at-product-default

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep the signed-out login at the product appearance  
**Who:** Workspace administrator  
**Given:** Managed Cloud signed Linux Engine, disposable Compose project and synthetic accounts.  
**When:** Publish workspace branding and confirm a fresh signed-out login retains SubKit appearance while a signed-in member receives the workspace branding.  
**Read back through:** Cockpit Chromium and independent HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A fresh unbranded login retains the SubKit title and does not show the workspace subtitle after customization, while a fresh signed-in Cockpit displays the subtitle.

Harness: [`qa/exploratory/settings-round2/journey.mjs`](../../../qa/exploratory/settings-round2/journey.mjs)
