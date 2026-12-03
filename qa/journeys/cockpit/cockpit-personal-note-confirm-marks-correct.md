# cockpit-personal-note-confirm-marks-correct

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Confirm marks the note correct and the note displays Confirmed by you.  
**Who:** Workspace administrator  
**Given:** Synthetic encrypted database seeds in an isolated release database; Cockpit interactions in Chromium and separate tab HTTP readback.  
**When:** Use the visible Cockpit controls and verify the rendered note state and independent Engine readback.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/set-subkit-up-for-yourself.en.md:103. Confirm marks the note correct and the note displays Confirmed by you.

Harness: [`qa/exploratory/cockpit-personal-note-lifecycle/journey.mjs`](../../../qa/exploratory/cockpit-personal-note-lifecycle/journey.mjs)
