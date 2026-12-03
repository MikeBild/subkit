# cockpit-personal-note-restore-moves-to-in-use

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Restoring an archived note puts it back in the In use list.  
**Who:** Workspace administrator  
**Given:** Synthetic encrypted database seeds in an isolated release database; Cockpit interactions in Chromium and separate tab HTTP readback.  
**When:** Use the visible Cockpit controls and verify the rendered note state and independent Engine readback.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/set-subkit-up-for-yourself.en.md:106. Restoring an archived note puts it back in the In use list.

Harness: [`qa/exploratory/cockpit-personal-note-lifecycle/journey.mjs`](../../../qa/exploratory/cockpit-personal-note-lifecycle/journey.mjs)
