# cockpit-personal-note-forget-removes-record

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Confirmed Forget permanently removes the note while another note still exists.  
**Who:** Workspace administrator  
**Given:** Synthetic encrypted database seeds in an isolated release database; Cockpit interactions in Chromium and separate tab HTTP readback.  
**When:** Use the visible Cockpit controls and verify the rendered note state and independent Engine readback.  
**Read back through:** Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. apps/engine/src/http/reference/set-subkit-up-for-yourself.en.md:107. Confirmed Forget permanently removes the note while another note still exists.

Harness: [`qa/exploratory/cockpit-personal-note-lifecycle/journey.mjs`](../../../qa/exploratory/cockpit-personal-note-lifecycle/journey.mjs)
