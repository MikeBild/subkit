# cockpit-guide-missing-chapter-recovers-through-overview

Cockpit journey. Generated from `qa/journeys/catalog.json`; edit the catalog, not this file.

**Goal:** Open an unknown chapter and use Cockpit’s recovery action to return home and reopen a valid guide.  
**Who:** Documentation reader  
**Given:** Hosted ubuntu-24.04, signed release assets verified by qa/release.py, digest-pinned Engine image, isolated Compose project per suite, committed QA harnesses.  
**When:** Open an unknown chapter and use Cockpit’s recovery action to return home and reopen a valid guide.  
**Read back through:** Cockpit and Engine HTTP  
**Status:** automated · suite `launcher-cockpit-guide-navigation-b`

**Then (acceptance criteria):**

1. The recovery link for an unknown chapter opens the administrator’s home in Chat. Account Help then opens the index, where a known chapter can be reopened.

Harness: [`qa/exploratory/cockpit-guide-navigation-b/journey.mjs`](../../../qa/exploratory/cockpit-guide-navigation-b/journey.mjs)
