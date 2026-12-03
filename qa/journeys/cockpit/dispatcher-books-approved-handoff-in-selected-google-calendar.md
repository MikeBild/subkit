# dispatcher-books-approved-handoff-in-selected-google-calendar

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Book the approved dispatch handoff at the intended local time in the selected calendar  
**Who:** Dispatch operator  
**Given:** Signed Engine and genuine Chromium on managed Linux. Built-in Google Calendar connector template configured for owned loopback OAuth and calendar storage. The workflow was authored for the business goal.  
**When:** Install the Google Calendar template, sign in to the isolated provider, author and approve a bounded workflow in Cockpit, then run the saved version.  
**Read back through:** Public HTTP and Cockpit  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. The approved run creates one handoff with the specified content at 09:30–10:15 Europe/Berlin in the dispatch calendar. The warehouse calendar keeps its existing event.

Harness: [`qa/exploratory/google-calendar-workflow/journey.mjs`](../../../qa/exploratory/google-calendar-workflow/journey.mjs)
