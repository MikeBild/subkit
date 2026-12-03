# dispatcher-builds-complete-paginated-calendar-handoff-list

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Build a complete handoff list for the selected shift window and calendar  
**Who:** Dispatch operator  
**Given:** Signed Engine and Chromium on managed Linux. Built-in Google Calendar template with isolated OAuth and calendar fixture. Authored workflow and ordinary Cockpit approval.  
**When:** Approve and run the authored calendar read with explicit cursor pagination and reopen its result.  
**Read back through:** Cockpit Chromium and independent fixture readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. List all actual dispatch handoffs in the selected calendar and window. Exclude similarly named rehearsals, neighboring calendar entries, and events at the excluded window edges. Preserve both calendars.

Harness: [`qa/exploratory/google-calendar-workflow/journey.mjs`](../../../qa/exploratory/google-calendar-workflow/journey.mjs)
