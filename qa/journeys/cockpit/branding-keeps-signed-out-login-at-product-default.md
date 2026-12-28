# branding-keeps-signed-out-login-at-product-default

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep the signed-out login at the product appearance  
**Who:** Workspace administrator  
**Given:** Managed Cloud signed Linux Engine, disposable Compose project and synthetic accounts.  
**When:** Publish workspace branding and confirm a fresh signed-out login retains SubKit appearance while a signed-in member receives the workspace branding.  
**Read back through:** Cockpit Chromium and independent HTTP  
**Status:** automated, known to fail · suite `launcher-qa14505-cockpit` · The signed-in browser Cockpit does not display the workspace subtitle. After PUT /v1/tenant/branding answered 200 and a second administrator read subtitle "Synthetic branded entry QA14505" back at revision 1, a fresh signed-in member session showed the workspace name as browser title but the subtitle nowhere on the page. The shell renders the WorkspaceSwitcher instead of BrandingWordmark (the only component that shows the subtitle) unless the Cockpit runs as an installed app (apps/cockpit/src/app/shell.tsx:82), so the documented "optional subtitle below the name" never reaches a browser session. The signed-out login part of the criterion holds.

**Then (acceptance criteria):**

1. A fresh unbranded login retains the SubKit title and does not show the workspace subtitle after customization, while a fresh signed-in Cockpit displays the subtitle.

Harness: [`qa/cockpit/qa14505/journey.mjs`](../../../qa/cockpit/qa14505/journey.mjs)
