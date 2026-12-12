# workspace-admin-sees-one-overview-refresh-per-event-burst

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The Inbox refreshes once per event burst while its rail counts only collected items (UI-16 shell contract; owner decision on #1353).  
**Status:** automated · suite `launcher-workspace-admin-sees-one-overview-refresh-per-event-burst`

**Then (acceptance criteria):**

1. One successful GET /v1/attention per burst, at least 450 ms after its last event; at most one per 2 seconds during a continuous stream, with at most one trailing refresh.
2. The visible nav-intake-count counts only intake_collected items (hidden at zero), never revisits an older value, and equals the collected-item count in the independent reader readback.
3. The complete settled Inbox list, including connector entries, individual clips and source groups, equals independent GET /v1/attention and GET /v1/intake/items readbacks; restoring a connector changes the list without increasing the collected-item rail count.
