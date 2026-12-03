# http-notifications-reject-duplicate-working-days

Engine HTTP API journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Keep a working-hours schedule when duplicate days are entered  
**Who:** Workspace member  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Save two distinct weekdays, then submit a replacement with a duplicate weekday and changed start time.  
**Read back through:** HTTP  
**Status:** automated · suite `launcher-http-notification-preferences`

**Then (acceptance criteria):**

1. Each weekday is allowed at most once; a rejected duplicate update must leave the saved schedule unchanged.

Harness: [`qa/exploratory/http-notification-preferences/journey.mjs`](../../../qa/exploratory/http-notification-preferences/journey.mjs)
