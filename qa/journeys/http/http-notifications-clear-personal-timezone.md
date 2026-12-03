# http-notifications-clear-personal-timezone

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Return to the workspace notification time zone without resetting delivery preferences  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Save a daily summary with a personal IANA zone, then explicitly clear the zone.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-notification-preferences`

**Then (acceptance criteria):**

1. A null personal time zone is saved for workspace inheritance without changing the daily summary or critical breakthrough.

Harness: [`qa/exploratory/http-notification-preferences/journey.mjs`](../../../qa/exploratory/http-notification-preferences/journey.mjs)
