# cockpit-personal-note-edit-retains-earlier-text

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Edit replaces the text and keeps the original under Earlier versions.  
**Who:** Workspace administrator  
**Given:** Synthetic encrypted database seeds in an isolated release database; Cockpit interactions in Chromium and separate tab HTTP readback.  
**When:** Use the visible Cockpit controls and verify the rendered note state and independent Engine readback.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/set-subkit-up-for-yourself.en.md:104. Edit replaces the text and keeps the original under Earlier versions.

Harness: [`qa/exploratory/cockpit-personal-note-lifecycle/journey.mjs`](../../../qa/exploratory/cockpit-personal-note-lifecycle/journey.mjs)
