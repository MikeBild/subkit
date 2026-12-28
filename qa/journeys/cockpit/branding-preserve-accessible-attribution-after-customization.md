# branding-preserve-accessible-attribution-after-customization

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Retain accessible SubKit attribution after customization  
**Who:** Workspace branding administrator  
**Given:** Managed Cloud, signed Engine, isolated Compose project and synthetic workspace.  
**When:** Save a custom subtitle and palette, read persisted branding, then open a new browser session and inspect the accessibility tree.  
**Read back through:** HTTP save and readback, fresh signed-in Cockpit  
**Status:** automated, known to fail · suite `launcher-qa14505-cockpit` · The accessible "powered by SubKit" credit is missing while custom branding is active. With subtitle and palette indigo saved (HTTP 200, read back by a second administrator at revision 1), a fresh signed-in Cockpit session receives that branding as configured at revision 1 from /v1/cockpit/bootstrap, but its accessibility tree contains no "powered by SubKit" node. BrandingAttribution (apps/cockpit/src/features/settings/ui/branding-mark.tsx) is not rendered anywhere in the shell; only the Settings editor preview contains the text. cockpit-branding.en.md promises that the attribution remains with your own branding.

**Then (acceptance criteria):**

1. A fresh signed-in Cockpit session exposes the powered by SubKit credit in its accessibility tree while custom branding is active.

Harness: [`qa/cockpit/qa14505/journey.mjs`](../../../qa/cockpit/qa14505/journey.mjs)
