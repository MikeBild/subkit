# http-notifications-disable-critical-breakthrough-keeps-schedule

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Turning critical breakthrough off changes only the toggle and retains the working-hours schedule and personal timezone.  
**Who:** Workspace member  
**Given:** Synthetic local workspace with separate bearer and session credentials.  
**When:** Toggle critical breakthrough with a bearer credential and verify saved preferences through the signed-in browser session.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Turning critical breakthrough off changes only the toggle and retains the working-hours schedule and personal timezone.

Harness: [`qa/exploratory/http-working-days-and-critical-toggle/journey.mjs`](../../../qa/exploratory/http-working-days-and-critical-toggle/journey.mjs)
