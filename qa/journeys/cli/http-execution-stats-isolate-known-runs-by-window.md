# http-execution-stats-isolate-known-runs-by-window

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Exclude actual executions outside either edge of a selected report window.  
**Who:** Workflow operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Read three individual executions through the signed CLI and request broad and narrow HTTP statistics windows.  
**Read back through:** HTTP + CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A window beginning between the first and second runs and ending between the second and third counts only the second run.

Harness: [`qa/exploratory/execution-calendar/journey.mjs`](../../../qa/exploratory/execution-calendar/journey.mjs)
