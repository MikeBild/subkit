# http-execution-stats-local-calendar-date-crosses-utc-midnight

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Place a run under its correct local calendar date when that date differs from UTC.  
**Who:** Workflow operator  
**Given:** Managed Cloud isolated signed Engine and PostgreSQL, synthetic writer and independent reader.  
**When:** Read the same execution through the signed CLI and query its daily HTTP statistics in UTC and Pacific/Honolulu.  
**Read back through:** HTTP + CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A daily report places one run under the requested local calendar date, even when that date differs from UTC, without changing the count.

Harness: [`qa/exploratory/execution-calendar/journey.mjs`](../../../qa/exploratory/execution-calendar/journey.mjs)
