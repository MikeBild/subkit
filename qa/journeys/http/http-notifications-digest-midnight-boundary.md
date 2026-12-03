# http-notifications-digest-midnight-boundary

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A daily digest scheduled at 23:59 survives an attempted replacement with the invalid time 24:00.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace with separate API key writes and session-authenticated HTTP readback.  
**When:** Save the highest valid value, attempt an invalid replacement, and read back the saved setting.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A daily digest scheduled at 23:59 survives an attempted replacement with the invalid time 24:00.

Harness: [`qa/exploratory/http-name-and-digest-limits/journey.mjs`](../../../qa/exploratory/http-name-and-digest-limits/journey.mjs)
