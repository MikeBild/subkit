# workspace-monthly-spend-park-and-resume-model-work

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Park model work at the workspace monthly limit and resume it automatically  
**Who:** Workspace administrator and member  
**Given:** Synthetic usage in the current UTC month. No real money; month rollover, tasks and chat are outside the measurement.  
**When:** Reach the monthly limit, start normal model work, check side effects per run, and raise the limit in a fresh admin session.  
**Read back through:** Cockpit and independent HTTP readback  
**Status:** automated · suite `monthly-spend`

**Then (acceptance criteria):**

1. Model work waits without an extra model call or completion effect. Raising the limit resumes exactly the same run once.

Harness: [`qa/exploratory/monthly-spend/journey.mjs`](../../../qa/exploratory/monthly-spend/journey.mjs)
