# branding-customize-visible-theme-logos

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Untertitel, Palette und Theme-Logos veröffentlichen  
**Who:** Workspace-Administrator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Untertitel, Palette und zwei Logos speichern und in beiden Themes neu laden.  
**Read back through:** Cockpit, CLI und HTTP  
**Status:** automated · suite `branding`

**Then (acceptance criteria):**

1. Beide Themes zeigen Untertitel, gewählte Palette und das zugehörige normalisierte Logo.

Harness: [`qa/exploratory/branding/journey.mjs`](../../../qa/exploratory/branding/journey.mjs)
