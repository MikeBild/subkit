# dispatcher-reschedules-the-selected-existing-calendar-handoff

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Reschedule the selected existing dispatch handoff and preserve its identity  
**Who:** Dispatch operator  
**Given:** Signed Engine and genuine Chromium on managed Linux. Built-in Google Calendar connector template configured for owned loopback OAuth and calendar storage. The workflow was authored for the business goal.  
**When:** Approve the bounded workflow for the existing handoff, run it, and compare the independent calendar state.  
**Read back through:** Public HTTP and Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Move the selected existing event from 09:30–10:15 to 13:45–14:30 Europe/Berlin. Keep its ID and descriptive fields and preserve both neighboring events.

Harness: [`qa/exploratory/google-calendar-workflow/journey.mjs`](../../../qa/exploratory/google-calendar-workflow/journey.mjs)
