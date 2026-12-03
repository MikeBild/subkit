# operator-refuse-activation-of-superseded-runtime-candidate

CLI journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Refuse activation of an obsolete candidate and activate the newest  
**Who:** Engine operator  
**Given:** Managed Cloud Linux. Signed Engine and CLI, isolated PostgreSQL and local workspace, separate synthetic operator identities. Chromium reopened HTTP responses.  
**When:** Save two sequential candidates, try activating the older one, read the active revision through the other identity and then activate the newest.  
**Read back through:** Public HTTP and signed Linux CLI  
**Status:** spec only, waiting for a harness

**Then (acceptance criteria):**

1. Activating the superseded revision returns HTTP 409 with no change to the active revision. The latest revision can still be activated.

Harness: [`qa/exploratory/operator-config-conflicts/journey.mjs`](../../../qa/exploratory/operator-config-conflicts/journey.mjs)
