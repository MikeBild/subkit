# cockpit-notification-rule-pause-resume-keeps-route

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Pause and resume the same rule in Cockpit without changing its destination.  
**Who:** Notification operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Pause and resume the same rule in Cockpit without changing its destination.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-notification-rules-b`

**Then (acceptance criteria):**

1. Pausing and resuming a rule changes its active state in place and keeps the rule identity and destination.

Harness: [`qa/exploratory/cockpit-notification-rules-b/journey.mjs`](../../../qa/exploratory/cockpit-notification-rules-b/journey.mjs)
