# personal-profile-retains-unicode-display-name-after-fresh-login

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reopen a Unicode display name in a fresh personal profile  
**Who:** Workspace administrator  
**Given:** Managed Cloud signed Linux Engine, disposable Compose project and synthetic accounts.  
**When:** Save a personal Unicode display name through Cockpit, then find it in a fresh session without changing the workspace name or another person's profile.  
**Read back through:** Cockpit and independent authenticated bootstrap readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Saving a Unicode personal display name in Cockpit returns HTTP 200. A fresh session retains the exact name and an independent person retains their own name and workspace name.

Harness: [`qa/exploratory/settings-round3/journey.mjs`](../../../qa/exploratory/settings-round3/journey.mjs)
