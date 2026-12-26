# workspace-admin-sees-one-overview-refresh-per-event-burst

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** The Inbox refreshes once per event burst while its rail counts every row of the list (UI-16 shell contract; owner decision of 2026-12-24, supersedes #1353).  
**Status:** automated · suite `launcher-workspace-admin-sees-one-overview-refresh-per-event-burst`

**Then (acceptance criteria):**

1. One successful GET /v1/attention per burst, at least 450 ms after its last event; at most one per 2 seconds during a continuous stream, with at most one trailing refresh.
2. The visible nav-intake-count counts every row of the Inbox (hidden at zero), never revisits an older value, and equals the number of rows in the independent reader readbacks.
3. The complete settled Inbox list, including connector entries, individual clips and source groups, equals independent GET /v1/attention and GET /v1/intake/items readbacks; restoring a connector raises the list and the rail count by one.
