# cockpit-notification-rule-search-finds-localized-name

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Find a rule with a case-insensitive localized name and exclude the other rules.  
**Who:** Notification operator  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Find a rule with a case-insensitive localized name and exclude the other rules.  
**Read back through:** Cockpit  
**Status:** automated · suite `launcher-cockpit-notification-rules-b`

**Then (acceptance criteria):**

1. Case-insensitive localized rule search keeps the matching rule and filters out its sibling without altering stored rules.

Harness: [`qa/exploratory/cockpit-notification-rules-b/journey.mjs`](../../../qa/exploratory/cockpit-notification-rules-b/journey.mjs)
