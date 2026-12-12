# workspace-admin-sees-retiring-endpoint-then-gone-in-cockpit

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The administrator sees retirement and removal in the Cockpit Inbox.  
**Status:** automated · suite `launcher-workspace-admin-sees-retiring-endpoint-then-gone-in-cockpit`

**Then (acceptance criteria):**

1. A Sunset 60 days ahead is decide/notice with its deadline, the localized Retires on date – update now sentence and Retirement announced badge in the Inbox.
2. After HTTP 410 the same connector is failing/urgent with endpoint_removed, the established localized needs-update error sentence and the Endpoint gone badge in English and German; a future Sunset is never an outage start.
3. Independent API readback and deprecation log assertions remain required; HTTP 404 never becomes endpoint_removed or shows gone wording or badges.
