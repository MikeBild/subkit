# http-workspace-name-length-boundary

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** A 120-character Unicode workspace name persists exactly. A 121-character replacement cannot overwrite it.  
**Who:** Workspace administrator  
**Given:** Synthetic workspace with separate API key writes and session-authenticated HTTP readback.  
**When:** Save the highest valid value, attempt an invalid replacement, and read back the saved setting.  
**Read back through:** HTTP  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. A 120-character Unicode workspace name persists exactly. A 121-character replacement cannot overwrite it.

Harness: [`qa/exploratory/http-name-and-digest-limits/journey.mjs`](../../../qa/exploratory/http-name-and-digest-limits/journey.mjs)
