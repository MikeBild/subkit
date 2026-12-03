# cockpit-notification-rule-cancel-keeps-server-state

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Cancel editing a rule and reopen its original settings.  
**Who:** Notification operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Cancel editing a rule and reopen its original settings.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-notification-rules-b`

**Then (acceptance criteria):**

1. Cancelling an edited name leaves the original rule unchanged in HTTP and after a fresh Cockpit navigation.

Harness: [`qa/exploratory/cockpit-notification-rules-b/journey.mjs`](../../../qa/exploratory/cockpit-notification-rules-b/journey.mjs)
