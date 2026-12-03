# cockpit-notification-channel-search-finds-platform

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find channels by platform while excluding a different platform.  
**Who:** Notification operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Find channels by platform while excluding a different platform.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-notification-rules-b`

**Then (acceptance criteria):**

1. Search by platform leaves the Slack destination visible, excludes Teams and does not change capability or stored channels.

Harness: [`qa/exploratory/cockpit-notification-rules-b/journey.mjs`](../../../qa/exploratory/cockpit-notification-rules-b/journey.mjs)
