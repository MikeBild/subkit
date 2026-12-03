# dispatcher-plans-from-moved-and-cancelled-series-occurrences

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Plan dispatch coverage from the actual occurrences of a changed briefing series  
**Who:** Dispatch operator  
**Given:** Signed Engine and Chromium on managed Linux. Built-in Google Calendar template with isolated OAuth and calendar fixture. Authored workflow and ordinary Cockpit approval.  
**When:** Approve and run a workflow that reads instances for the selected recurring event and reopen its plan.  
**Read back through:** Cockpit Chromium and independent fixture readback  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Use the moved occurrence’s actual time and location, retain the ordinary occurrence, and omit the cancelled occurrence. Preserve the series and neighboring calendar.

Harness: [`qa/exploratory/google-calendar-workflow/journey.mjs`](../../../qa/exploratory/google-calendar-workflow/journey.mjs)
