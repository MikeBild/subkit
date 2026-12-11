# workspace-admin-sees-one-overview-refresh-per-event-burst

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The administrator sees the Inbox update after a burst of connector events.  
**Status:** automated · suite `launcher-workspace-admin-sees-one-overview-refresh-per-event-burst`

**Then (acceptance criteria):**

1. A short burst of at least 20 connector updates produces one successful attention refresh after the burst settles. Sustained updates respect the refresh window.
2. The sampled badge advances once. In the Inbox it counts a newly captured item, while restoring the connector makes its row visible. The historical Overview counts attention entries.
3. The final badge and visible entries agree with independent API reads. The browser requests match the Engine access log.
